import pino from "pino";
import { env, isProd, isTest } from "@/env";

/**
 * Logger estruturado (pino) com scrub de PII/segredos.
 *
 * Por que estruturado: em produção (VPS) os logs vão para stdout em JSON, prontos
 * para um coletor. Emitir JSON direto (sem transport/worker-thread) mantém o pino
 * síncrono e amigável a container — o `pino` está em `serverExternalPackages`
 * (next.config) para o bundler não tentar empacotar seus requires dinâmicos.
 *
 * `redact` remove campos sensíveis ANTES de serializar — LGPD e higiene de
 * segredos. A lista cobre os nomes que de fato circulam nos nossos objetos de log
 * (e-mail, CPF, hashes/tokens, dados de cartão, cabeçalhos de auth), em vários
 * níveis (wildcards). Logar SEMPRE via objeto (`logger.error({ err, orderNumber },
 * "msg")`) — o scrub atua sobre as chaves do objeto, não sobre string interpolada.
 */
const REDACT_PATHS = [
  "email",
  "*.email",
  "*.*.email",
  "*.*.*.email",
  "cpf",
  "*.cpf",
  "*.*.cpf",
  "*.*.*.cpf",
  "cpfEncrypted",
  "*.cpfEncrypted",
  "customerCpfEncrypted",
  "*.customerCpfEncrypted",
  "password",
  "*.password",
  "passwordHash",
  "*.passwordHash",
  "token",
  "*.token",
  "tokenHash",
  "*.tokenHash",
  "cardToken",
  "*.cardToken",
  "cardNumber",
  "*.cardNumber",
  "authorization",
  "*.authorization",
  'headers["authorization"]',
  'headers["cookie"]',
  'req.headers["authorization"]',
  'req.headers["cookie"]',
];

function defaultLevel(): pino.LevelWithSilent {
  if (isTest) return "silent"; // testes não devem poluir a saída
  return isProd ? "info" : "debug";
}

export const logger = pino({
  level: env.LOG_LEVEL ?? defaultLevel(),
  redact: { paths: REDACT_PATHS, censor: "[REDACTED]" },
  // Serializa Error com stack/mensagem (o campo convencional é `err`).
  serializers: { err: pino.stdSerializers.err },
});

export type Logger = typeof logger;
