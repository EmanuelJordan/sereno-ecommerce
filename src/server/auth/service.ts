import type { User } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { EMAIL_TAKEN, INVALID_CREDENTIALS } from "./errors";
import { fakeVerify, hashPassword, verifyPassword } from "./password";
import type { LoginInput, RegisterInput } from "./schemas";

/**
 * Lógica de negócio de cadastro/login. Não mexe em cookies nem em sessões —
 * quem orquestra isso é o route handler (cria sessão + cookie após sucesso).
 */

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string }).code === "P2002";
}

/**
 * Cria um usuário CUSTOMER. A unicidade do e-mail é garantida pelo índice do
 * banco: em vez de checar-antes-de-inserir (sujeito a corrida), inserimos e
 * traduzimos a violação P2002 para um erro de domínio.
 */
export async function registerUser(input: RegisterInput): Promise<User> {
  const passwordHash = await hashPassword(input.password);

  try {
    return await db.user.create({
      data: {
        email: input.email, // já normalizado pelo schema
        passwordHash,
        fullName: input.fullName ?? null,
        termsAcceptedAt: new Date(), // acceptTerms é `literal(true)` no schema
        marketingOptIn: input.marketingOptIn,
      },
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw EMAIL_TAKEN;
    throw err;
  }
}

/**
 * Verifica credenciais. Falha com a MESMA mensagem genérica se o e-mail não
 * existe ou a senha está errada, e gasta tempo de CPU equivalente (fakeVerify)
 * no caminho "usuário inexistente" — assim o tempo de resposta não denuncia
 * quais e-mails têm conta.
 */
export async function authenticateUser(input: LoginInput): Promise<User> {
  const user = await db.user.findUnique({ where: { email: input.email } });

  if (!user || user.deletedAt) {
    await fakeVerify(input.password);
    throw INVALID_CREDENTIALS;
  }

  const valid = await verifyPassword(user.passwordHash, input.password);
  if (!valid) throw INVALID_CREDENTIALS;

  return user;
}
