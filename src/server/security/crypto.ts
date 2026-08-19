import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { env } from "@/env";

/**
 * Cifragem simétrica autenticada (AES-256-GCM) para PII em repouso — hoje o CPF
 * do cliente, guardado cifrado no snapshot do pedido (LGPD). Só é decifrado
 * transitoriamente para enviar ao gateway / emitir NF-e.
 *
 * A chave AES de 32 bytes é derivada por SHA-256 do segredo `CPF_ENCRYPTION_KEY`
 * (validado com >= 32 chars no boot). Derivar por hash — em vez de exigir que o
 * segredo seja exatamente 32 bytes em base64 — deixa o módulo robusto a qualquer
 * formato de segredo (dev, CI, produção) sem cair na conta de bytes. O segredo em
 * si precisa ter alta entropia (gere com `openssl rand -base64 32`).
 *
 * Formato do texto cifrado: `1.<iv>.<tag>.<ciphertext>`, tudo base64url. O prefixo
 * de versão permite rotação de esquema/algoritmo no futuro sem ambiguidade.
 */

const VERSION = "1";
const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12; // GCM recomenda nonce de 96 bits
const KEY = createHash("sha256").update(env.CPF_ENCRYPTION_KEY).digest();

/** Cifra um texto claro. Devolve o envelope versionado (seguro para persistir). */
export function encrypt(plaintext: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, KEY, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    VERSION,
    iv.toString("base64url"),
    tag.toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

/**
 * Decifra um envelope produzido por `encrypt`. Lança se o formato/versão for
 * inválido ou se a tag de autenticação não bater (dado adulterado ou chave
 * trocada) — nunca devolve texto silenciosamente corrompido.
 */
export function decrypt(payload: string): string {
  const parts = payload.split(".");
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new Error("Texto cifrado inválido ou de versão desconhecida.");
  }
  const [, ivB64, tagB64, ctB64] = parts;
  const iv = Buffer.from(ivB64!, "base64url");
  const tag = Buffer.from(tagB64!, "base64url");
  const ciphertext = Buffer.from(ctB64!, "base64url");

  const decipher = createDecipheriv(ALGORITHM, KEY, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(), // lança se a tag GCM não autenticar
  ]);
  return plaintext.toString("utf8");
}

/**
 * Compara duas strings em tempo constante (anti timing attack). Hasheia ambas
 * para SHA-256 antes do `timingSafeEqual` — assim o comprimento das entradas não
 * vaza pela duração e os buffers sempre têm o mesmo tamanho (o `timingSafeEqual`
 * lança se os tamanhos diferem). Uso: segredos de tamanho variável (Bearer de
 * cron, assinaturas).
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}
