import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { logger } from "@/server/observability/logger";
import { USER_NOT_FOUND } from "./errors";

/**
 * Anonimização de usuário (LGPD — direito ao esquecimento).
 *
 * Sobrescreve a PII do titular em TODOS os lugares onde ela repousa, mas RETÉM os
 * pedidos (obrigação fiscal): valores, itens e número do pedido continuam, sem os
 * dados pessoais. É um soft-delete — a linha `User` permanece (mantendo as FKs de
 * histórico/auditoria íntegras), porém esvaziada de PII e marcada com `deletedAt`,
 * o que já bloqueia autenticação (ver auth/service e validateSessionToken).
 *
 * O que é sobrescrito:
 *  - User: email → tombstone, fullName/phone/cpf(+last4) → null, senha
 *    invalidada, marketing OFF, deletedAt setado.
 *  - Order (snapshots imutáveis de PII): email → tombstone (NOT NULL), customerName
 *    → null, customerCpfEncrypted → null, shippingAddress → marcador anonimizado.
 *  - Address (agenda do titular): apagadas.
 *  - Session: apagadas (não autentica mais).
 *  - Cart: apagado (sem PII, mas atado à conta).
 *
 * Idempotente: um usuário já anonimizado retorna sem reprocessar. Tudo numa
 * transação — ou anonimiza por completo, ou nada.
 */

// Marcador que substitui o snapshot de endereço no pedido (mantém a forma com
// campos nulos para não quebrar leitores que acessam as chaves).
const ANONYMIZED_ADDRESS = {
  anonymized: true,
  recipientName: null,
  phone: null,
  cep: null,
  street: null,
  number: null,
  complement: null,
  district: null,
  city: null,
  state: null,
  country: "BR",
} satisfies Prisma.InputJsonValue;

export interface AnonymizeResult {
  userId: string;
  ordersRetained: number;
  alreadyAnonymized: boolean;
}

export async function anonymizeUser(userId: string): Promise<AnonymizeResult> {
  const result = await db.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, deletedAt: true },
    });
    if (!user) throw USER_NOT_FOUND;

    // Alcança TAMBÉM os pedidos feitos como CONVIDADO com o e-mail desta pessoa
    // (antes de ela ter conta): userId nulo, mas o snapshot carrega a mesma PII.
    // O e-mail é único por usuário, então casar por ele não pega pedido de outro.
    const orderFilter = {
      OR: [{ userId }, { email: user.email }],
    };

    const ordersRetained = await tx.order.count({ where: orderFilter });

    // Já anonimizado → no-op idempotente (não re-tombstona nem reconta como novo).
    if (user.deletedAt) {
      return { userId, ordersRetained, alreadyAnonymized: true };
    }

    // Tombstone único por usuário (o id é único → não colide no índice de email).
    const tombstone = `anonymized+${userId}@anonymized.invalid`;

    // 1) Snapshots de PII nos pedidos (retidos por base fiscal, sem dados pessoais).
    const ownOrders = await tx.order.findMany({
      where: orderFilter,
      select: { id: true },
    });
    const orderIds = ownOrders.map((o) => o.id);

    await tx.order.updateMany({
      where: orderFilter,
      data: {
        email: tombstone,
        customerName: null,
        customerCpfEncrypted: null,
        shippingAddress: ANONYMIZED_ADDRESS,
      },
    });

    // Payloads crus de webhook do gateway podem embutir nome/e-mail/documento do
    // cliente — apaga o JSON dos eventos de pagamento destes pedidos.
    if (orderIds.length > 0) {
      const payments = await tx.payment.findMany({
        where: { orderId: { in: orderIds } },
        select: { id: true },
      });
      const paymentIds = payments.map((p) => p.id);
      if (paymentIds.length > 0) {
        await tx.paymentEvent.updateMany({
          where: { paymentId: { in: paymentIds } },
          data: { payload: { anonymized: true } },
        });
      }
    }

    // 2) Agenda de endereços do titular → apagada.
    await tx.address.deleteMany({ where: { userId } });

    // 3) Sessões e carrinhos → apagados.
    await tx.session.deleteMany({ where: { userId } });
    await tx.cart.deleteMany({ where: { userId } });

    // 4) O próprio usuário: PII zerada, senha invalidada, soft-delete.
    await tx.user.update({
      where: { id: userId },
      data: {
        email: tombstone,
        fullName: null,
        phone: null,
        cpfEncrypted: null,
        cpfLast4: null,
        // Sentinela sem formato PHC válido: verifyPassword devolve false (nunca
        // confere); o deletedAt abaixo já barra o login antes disso.
        passwordHash: "anonymized",
        marketingOptIn: false,
        emailVerifiedAt: null,
        deletedAt: new Date(),
      },
    });

    return { userId, ordersRetained, alreadyAnonymized: false };
  });

  if (!result.alreadyAnonymized) {
    logger.info(
      { userId, ordersRetained: result.ordersRetained },
      "lgpd: usuário anonimizado",
    );
  }
  return result;
}
