import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { User } from "@/generated/prisma/client";
import { UserRole } from "@/generated/prisma/enums";
import { SESSION_COOKIE } from "./cookies";
import { validateSessionToken } from "./session";

/**
 * Guards para Server Components / páginas (layout do admin na Fase 6).
 *
 * Aqui não há objeto request — lemos o cookie via `cookies()` de `next/headers`
 * e redirecionamos com `redirect()`. Route handlers usam guards.ts (que
 * respondem com envelope JSON em vez de redirecionar).
 */
export async function getCurrentUser(): Promise<User | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const result = await validateSessionToken(token);
  return result?.user ?? null;
}

/** Exige usuário logado; caso contrário manda para o login. */
export async function requireUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** Exige ADMIN; CUSTOMER logado cai para a home, anônimo vai ao login. */
export async function requireAdmin(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== UserRole.ADMIN) redirect("/");
  return user;
}
