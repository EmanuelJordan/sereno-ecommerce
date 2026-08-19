import { hash, verify } from "@node-rs/argon2";

/**
 * Hash de senha com Argon2id (padrão do @node-rs/argon2).
 *
 * Parâmetros seguindo o mínimo recomendado pela OWASP para Argon2id:
 *   - memoryCost 19 MiB (19456 KiB)
 *   - timeCost 2 iterações
 *   - parallelism 1
 * (Ver: OWASP Password Storage Cheat Sheet.) O sal é gerado internamente e
 * embutido no hash codificado, então `verify` não precisa dos parâmetros —
 * ele os lê do próprio hash.
 */
const ARGON2_OPTIONS = {
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(plain: string): Promise<string> {
  return hash(plain, ARGON2_OPTIONS);
}

/**
 * Verifica uma senha contra um hash. Retorna `false` (nunca lança) se o hash
 * for malformado, para o chamador tratar de forma uniforme como "não confere".
 */
export async function verifyPassword(
  passwordHash: string,
  plain: string,
): Promise<boolean> {
  try {
    return await verify(passwordHash, plain);
  } catch {
    return false;
  }
}

/**
 * Hash "isca" para gastar tempo de CPU comparável a uma verificação real quando
 * o e-mail informado no login não existe. Sem isso, um atacante mediria a
 * diferença de tempo de resposta para enumerar contas (timing oracle).
 *
 * Calculado sob demanda uma única vez e memoizado.
 */
let dummyHashPromise: Promise<string> | null = null;

function getDummyHash(): Promise<string> {
  dummyHashPromise ??= hashPassword("sereno::timing::placeholder::password");
  return dummyHashPromise;
}

/** Executa uma verificação Argon2id descartável, só para igualar o tempo. */
export async function fakeVerify(plain: string): Promise<void> {
  await verifyPassword(await getDummyHash(), plain);
}
