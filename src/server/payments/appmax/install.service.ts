import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { env } from "@/env";
import { db } from "@/server/db";
import { writeAudit } from "@/server/admin/audit";
import type { AdminActor } from "@/server/admin/context";
import { logger } from "@/server/observability/logger";
import { decrypt, encrypt } from "@/server/security/crypto";
import { appmaxRequest, getAppToken } from "./client";
import {
  getAppmaxAppCredentials,
  getAppmaxAppNumericalId,
  getAppmaxHosts,
  getAppmaxInstallSecret,
} from "./config";

/**
 * Fluxo de instalação do app Appmax (a integração Appmax) — gera as
 * credenciais TRANSACIONAIS do merchant. Roda raramente (instalação e
 * eventual reinstalação), mas é a fundação de tudo:
 *
 *  1. `beginAppmaxInstallation` — token do APP → `POST /app/authorize` →
 *     hash de uso único (TTL 1 h, consumido MESMO em falha). Devolve a URL
 *     para o TITULAR autorizar no painel.
 *  2. Durante o `POST /app/client/generate`, a Appmax faz um POST
 *     server-to-server na nossa URL de validação com
 *     `{app_id, client_id, client_secret, external_key}` —
 *     `handleAppmaxHealthCheck` valida a origem pela `external_key` (gerada
 *     por NÓS no passo 1: só a Appmax a conhece), persiste as credenciais
 *     (cifradas) e devolve `{external_id}` em < 5 s.
 *  3. O browser do titular volta na nossa `url_callback` com `?token=` →
 *     `completeAppmaxInstallation` troca o token pelas credenciais
 *     (entrega redundante — o health check já as persistiu; aqui é a
 *     confirmação exigida pela Appmax e um upsert idempotente).
 *
 * O passo 3 depende do browser do titular voltar. Quando ele não volta, o
 * suporte da Appmax confirmou o resgate: *"lembra da hash? usa ela e chama
 * /app/client/generate"* — por isso o passo 1 guarda o hash cifrado com o TTL
 * de 1 h e `completeAppmaxInstallationFromStore` refaz a troca a partir do
 * banco, sem o hash trafegar por chat, log ou barra de endereço.
 *
 * ⚠ Lição de 2026-08-06 (custou a instalação de produção): cada tentativa tem
 * a SUA `external_key`, e o health check pode chegar horas depois, referente a
 * uma tentativa anterior. Guardando só a última, três health checks REAIS da
 * Appmax foram recusados por "external_key não confere" — e cada um trazia o
 * `client_secret` do merchant, que só é entregue uma vez. Desde então as
 * tentativas vivem em `GatewayInstallAttempt` (plural) e o health check é
 * aceito se casar com QUALQUER tentativa recente que nós emitimos.
 *
 * ⚠ E o erro do `/app/client/generate` é genérico: com um token propositalmente
 * inválido a Appmax responde a MESMA mensagem *"re-check your validation
 * URL…"* (medido em produção, 2026-08-07). Ou seja, essa mensagem nunca
 * significou "sua URL está reprovada" — não tirar conclusão dela. O que decide
 * é o health check ter chegado e as credenciais terem sido gravadas.
 */

/** Falha de validação no fluxo de instalação (rota mapeia para 401). */
export class InstallValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InstallValidationError";
  }
}

/** Não há hash guardado utilizável (ausente ou vencido) — rota mapeia para 409. */
export class InstallHashUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InstallHashUnavailableError";
  }
}

const PROVIDER = "appmax";

/** TTL do hash de autorização (a integração Appmax: 1 h, uso único). */
const INSTALL_HASH_TTL_MS = 60 * 60 * 1000;

/**
 * Por quanto tempo uma `external_key` que NÓS emitimos continua valendo para
 * autenticar um health check. Bem mais largo que o TTL do hash de propósito: o
 * health check chegou 2 h depois da autorização em produção (2026-08-06) e ser
 * rígido aqui joga fora a única entrega das credenciais do merchant. A chave é
 * um UUID v4 que só a Appmax recebeu — a janela larga não afrouxa a defesa.
 */
const EXTERNAL_KEY_ACCEPT_MS = 7 * 24 * 60 * 60 * 1000;

export async function beginAppmaxInstallation(actor: AdminActor): Promise<{
  redirectUrl: string;
}> {
  const installSecret = getAppmaxInstallSecret();
  if (!installSecret) {
    throw new Error(
      "APPMAX_INSTALL_SECRET ausente — configure antes de iniciar a instalação.",
    );
  }
  const app = getAppmaxAppCredentials();
  const { adminUrl } = getAppmaxHosts();

  // Correlação da instalação: valor nosso, imprevisível, que a Appmax devolve
  // no health check — é como autenticamos aquele POST (que não tem assinatura).
  const externalKey = randomUUID();

  const token = await getAppToken();
  const response = await appmaxRequest<{ data?: { token?: string } }>(
    token,
    "/app/authorize",
    {
      body: {
        app_id: app.uuid, // App UUID — o Numerical ID aqui dá 422 (§3-B)
        external_key: externalKey,
        url_callback: `${env.APP_URL}/api/appmax/callback/${installSecret}`,
      },
    },
  );
  const hash = response.data?.token;
  if (!hash) {
    throw new Error("Appmax /app/authorize não devolveu o hash de instalação.");
  }

  // Não zera credenciais existentes: numa reinstalação, as antigas seguem
  // válidas até o novo `generate` concluir — só então são sobrescritas.
  // A tentativa é uma LINHA NOVA (nunca sobrescreve a anterior): o health check
  // de uma autorização antiga ainda precisa ser reconhecido.
  // Auditoria na MESMA transação (regra de toda mutação de admin).
  await db.$transaction(async (tx) => {
    const row = await tx.gatewayInstallation.upsert({
      where: { provider: PROVIDER },
      create: { provider: PROVIDER, externalKey },
      update: { externalKey },
      select: { id: true },
    });
    await tx.gatewayInstallAttempt.create({
      data: {
        provider: PROVIDER,
        externalKey,
        installHashEncrypted: encrypt(hash),
        hashExpiresAt: new Date(Date.now() + INSTALL_HASH_TTL_MS),
      },
    });
    await writeAudit(tx, actor, {
      action: "gateway.install.begin",
      entityType: "GatewayInstallation",
      entityId: row.id,
      metadata: { provider: PROVIDER },
    });
  });

  logger.info({ provider: PROVIDER }, "appmax: instalação iniciada (hash emitido)");
  return { redirectUrl: `${adminUrl}/appstore/integration/${hash}` };
}

interface HealthCheckPayload {
  app_id?: unknown;
  client_id?: unknown;
  client_secret?: unknown;
  external_key?: unknown;
}

/**
 * Health check da instalação. NÃO LOGAR o corpo (contém o client_secret do
 * merchant). Precisa responder em < 5 s — uma leitura + um update.
 */
export async function handleAppmaxHealthCheck(
  payload: unknown,
): Promise<{ external_id: string }> {
  const body = (payload ?? {}) as HealthCheckPayload;
  const externalKey = body.external_key;
  const clientId = body.client_id;
  const clientSecret = body.client_secret;

  if (
    typeof externalKey !== "string" ||
    typeof clientId !== "string" ||
    typeof clientSecret !== "string" ||
    !externalKey ||
    !clientId ||
    !clientSecret
  ) {
    throw new InstallValidationError(
      "Health check Appmax com payload incompleto.",
    );
  }

  // Casa com QUALQUER tentativa recente que NÓS emitimos, não só a última: o
  // health check da autorização anterior pode chegar depois da seguinte, e foi
  // exatamente assim que a instalação de produção se perdeu em 2026-08-06.
  const attempt = await db.gatewayInstallAttempt.findUnique({
    where: { externalKey },
    select: { id: true, provider: true, createdAt: true },
  });
  if (
    !attempt ||
    attempt.provider !== PROVIDER ||
    Date.now() - attempt.createdAt.getTime() > EXTERNAL_KEY_ACCEPT_MS
  ) {
    // ERROR, não warn: se isto for um health check de verdade, acabamos de
    // jogar fora a ÚNICA entrega do client_secret do merchant.
    logger.error(
      { provider: PROVIDER, tentativaConhecida: Boolean(attempt) },
      "appmax: health check com external_key não reconhecida — credenciais descartadas",
    );
    throw new InstallValidationError("external_key não confere.");
  }

  const expectedAppId = getAppmaxAppNumericalId();
  const receivedAppId =
    typeof body.app_id === "number" ? body.app_id : Number(body.app_id);
  if (expectedAppId !== null && receivedAppId !== expectedAppId) {
    logger.error(
      { provider: PROVIDER, esperado: expectedAppId, recebido: receivedAppId },
      "appmax: health check com app_id divergente — credenciais descartadas",
    );
    throw new InstallValidationError("app_id do health check não confere.");
  }

  // O external_id é NOSSO: UUID v4 por instalação, permanente, usado depois
  // como header `external-id` na tokenização de cartão no browser (§9.2).
  const externalId = randomUUID();
  const credenciais = {
    externalId,
    appId: Number.isFinite(receivedAppId) ? String(receivedAppId) : null,
    clientId,
    clientSecretEncrypted: encrypt(clientSecret),
    installedAt: new Date(),
  };
  await db.$transaction(async (tx) => {
    await tx.gatewayInstallation.upsert({
      where: { provider: PROVIDER },
      create: { provider: PROVIDER, externalKey, ...credenciais },
      update: credenciais,
    });
    await tx.gatewayInstallAttempt.update({
      where: { id: attempt.id },
      data: { completedAt: new Date() },
    });
  });

  logger.info(
    { provider: PROVIDER },
    "appmax: health check validado — credenciais do merchant persistidas",
  );
  return { external_id: externalId };
}

/** Troca o hash pelas credenciais na Appmax. Nada daqui pode ir para log. */
async function exchangeHashForCredentials(
  hashToken: string,
): Promise<{ clientId: string; clientSecret: string }> {
  const token = await getAppToken();
  const response = await appmaxRequest<{
    data?: { client?: { client_id?: string; client_secret?: string } };
  }>(token, "/app/client/generate", { body: { token: hashToken } });

  const client = response.data?.client;
  if (!client?.client_id || !client.client_secret) {
    throw new Error(
      "Appmax /app/client/generate não devolveu as credenciais do merchant.",
    );
  }
  return { clientId: client.client_id, clientSecret: client.client_secret };
}

/**
 * Grava as credenciais do merchant e aposenta o hash (já consumido pela
 * Appmax). Entrega redundante com o health check — as credenciais são
 * entregues UMA única vez, então persistir os dois caminhos é resiliência.
 */
async function persistMerchantCredentials(
  tx: Prisma.TransactionClient,
  creds: { clientId: string; clientSecret: string },
): Promise<void> {
  await tx.gatewayInstallation.update({
    where: { provider: PROVIDER },
    data: {
      clientId: creds.clientId,
      clientSecretEncrypted: encrypt(creds.clientSecret),
      installedAt: new Date(),
    },
  });
}

/**
 * A instalação está de pé? O health check e o `generate` são dois caminhos para
 * o mesmo fim, e o health check chega PRIMEIRO — dá para estar tudo pronto
 * mesmo com o `generate` respondendo erro (a mensagem deles é genérica).
 */
export async function isAppmaxInstalled(): Promise<boolean> {
  const row = await db.gatewayInstallation.findUnique({
    where: { provider: PROVIDER },
    select: { clientId: true, clientSecretEncrypted: true, externalId: true },
  });
  return Boolean(row?.clientId && row.clientSecretEncrypted && row.externalId);
}

/**
 * Troca o token do callback pelas credenciais do merchant. O token é de USO
 * ÚNICO e já foi consumido se o health check falhou — nesse caso é preciso
 * refazer `beginAppmaxInstallation` (incluindo nova autorização do titular).
 *
 * Se a troca falhar mas o health check já tiver gravado tudo, a instalação
 * está concluída: não transformar um erro cosmético deles em erro nosso.
 */
export async function completeAppmaxInstallation(
  hashToken: string,
): Promise<void> {
  let creds: { clientId: string; clientSecret: string };
  try {
    creds = await exchangeHashForCredentials(hashToken);
  } catch (err) {
    if (await isAppmaxInstalled()) {
      logger.warn(
        { provider: PROVIDER, err },
        "appmax: generate falhou, mas o health check já concluiu a instalação",
      );
      return;
    }
    throw err;
  }
  await persistMerchantCredentials(db, creds);
  logger.info({ provider: PROVIDER }, "appmax: instalação concluída");
}

/**
 * Refaz a troca do passo 3 com o hash guardado no passo 1 — o resgate indicado
 * pelo suporte da Appmax para quando o browser do titular não volta na
 * `url_callback`. Só admin dispara (auditado); o hash nunca sai do servidor.
 *
 * Em falha o hash NÃO é apagado: se o erro foi nosso (rede, timeout) ele ainda
 * pode valer dentro da hora, e uma segunda tentativa custa menos que refazer a
 * autorização com o titular. O TTL faz a limpeza.
 */
export async function completeAppmaxInstallationFromStore(
  actor: AdminActor,
): Promise<void> {
  const installation = await db.gatewayInstallation.findUnique({
    where: { provider: PROVIDER },
    select: { id: true },
  });
  // A tentativa mais recente que ainda vale: é a que o titular acabou de
  // autorizar. As anteriores continuam na tabela só para reconhecer o health
  // check delas.
  const attempt = await db.gatewayInstallAttempt.findFirst({
    where: { provider: PROVIDER, hashExpiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
    select: { installHashEncrypted: true },
  });

  if (!installation || !attempt) {
    throw new InstallHashUnavailableError(
      "Nenhum hash de instalação válido — recomece pela autorização do titular.",
    );
  }

  let creds: { clientId: string; clientSecret: string };
  try {
    creds = await exchangeHashForCredentials(decrypt(attempt.installHashEncrypted));
  } catch (err) {
    if (await isAppmaxInstalled()) {
      logger.warn(
        { provider: PROVIDER, err },
        "appmax: generate falhou no resgate, mas o health check já concluiu",
      );
      return;
    }
    throw err;
  }

  await db.$transaction(async (tx) => {
    await persistMerchantCredentials(tx, creds);
    await writeAudit(tx, actor, {
      action: "gateway.install.complete",
      entityType: "GatewayInstallation",
      entityId: installation.id,
      metadata: { provider: PROVIDER, via: "hash-guardado" },
    });
  });

  logger.info(
    { provider: PROVIDER },
    "appmax: instalação concluída pelo hash guardado",
  );
}
