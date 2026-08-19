"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { env } from "@/env";
import { UserRole } from "@/generated/prisma/enums";
import { safeRedirect } from "@/lib/safe-redirect";
import { sessionCookieOptions } from "@/server/auth/cookies";
import { SESSION_COOKIE } from "@/server/auth/constants";
import { AuthError } from "@/server/auth/errors";
import { loginSchema } from "@/server/auth/schemas";
import { authenticateUser } from "@/server/auth/service";
import { createSession } from "@/server/auth/session";
import { getClientIpFromHeaders } from "@/server/http/request";
import {
  loginIpRateLimiter,
  loginRateLimiter,
} from "@/server/security/rate-limit";

/**
 * Login pelo browser (Server Action) — necessário para o painel admin (Fase 6).
 * Os Server Actions já têm proteção CSRF nativa do Next (checagem de origin +
 * referência de action cifrada), então não repetimos o origin-check manual.
 *
 * Aplica os MESMOS throttles do endpoint de API (por IP e por IP+e-mail) e, em
 * falha, volta para /login?error=1 (sem denunciar se o e-mail existe).
 */

export async function loginAction(formData: FormData): Promise<void> {
  const h = await headers();
  const redirectTo = safeRedirect(String(formData.get("redirectTo") ?? ""), env.APP_URL);
  const backToLogin = `/login?error=1&redirect=${encodeURIComponent(redirectTo)}`;

  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) redirect(backToLogin);

  const ip = getClientIpFromHeaders(h);
  const ipLimit = await loginIpRateLimiter.check(ip);
  if (!ipLimit.ok) redirect(`/login?error=rate&redirect=${encodeURIComponent(redirectTo)}`);
  const rlKey = `${ip}:${parsed.data.email}`;
  const fineLimit = await loginRateLimiter.check(rlKey);
  if (!fineLimit.ok) redirect(`/login?error=rate&redirect=${encodeURIComponent(redirectTo)}`);

  let role: UserRole | null = null;
  try {
    const user = await authenticateUser(parsed.data);
    loginRateLimiter.reset(rlKey);
    const session = await createSession(user.id, {
      ipAddress: ip === "direct" || ip === "unknown" ? null : ip,
      userAgent: h.get("user-agent"),
    });
    const store = await cookies();
    store.set(SESSION_COOKIE, session.token, sessionCookieOptions(session.expiresAt));
    role = user.role;
  } catch (err) {
    if (err instanceof AuthError) redirect(backToLogin);
    throw err;
  }

  // Admin vai para o destino (default /admin); qualquer outro papel vai à home
  // (não há área logada de cliente ainda — Fase de frontend).
  redirect(role === UserRole.ADMIN ? redirectTo : "/");
}
