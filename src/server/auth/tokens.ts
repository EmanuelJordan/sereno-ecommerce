import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Tokens de sessão são opacos e de alta entropia (256 bits). O token em claro
 * vai só para o cookie do cliente; no banco guardamos apenas o SHA-256 dele
 * (ver model Session.tokenHash). Assim, um vazamento do banco não expõe tokens
 * utilizáveis — o atacante teria o hash, não o segredo.
 *
 * SHA-256 (rápido) é suficiente aqui porque o token tem entropia total: não há
 * espaço de busca para força-bruta como haveria numa senha humana. Por isso
 * NÃO usamos Argon2 para tokens (seria desperdício e abriria DoS).
 */
export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url"); // 43 chars, url-safe
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Compara dois hashes hex em tempo constante. Usado quando a comparação não é
 * feita pelo índice único do banco (ex.: verificações em memória).
 */
export function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}
