import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SerenoLens } from "@/components/sereno-lens";
import { UserRole } from "@/generated/prisma/enums";
import { getCurrentUser } from "@/server/auth/current-user";
import { loginAction } from "./actions";

export const metadata: Metadata = {
  title: "Entrar — Sereno",
  robots: { index: false, follow: false },
};

const MESSAGES: Record<string, string> = {
  "1": "E-mail ou senha incorretos.",
  rate: "Muitas tentativas. Aguarde alguns instantes.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; redirect?: string }>;
}) {
  const { error, redirect: redirectParam } = await searchParams;

  // Já autenticado: manda para o destino conforme o papel.
  const user = await getCurrentUser();
  if (user) redirect(user.role === UserRole.ADMIN ? "/admin" : "/");

  // Só um caminho interno simples é refletido no campo oculto; o Server Action
  // revalida por resolução de origem (anti open-redirect).
  const redirectTo =
    redirectParam &&
    redirectParam.startsWith("/") &&
    !redirectParam.startsWith("//") &&
    !redirectParam.includes("\\")
      ? redirectParam
      : "/admin";
  const message = error ? MESSAGES[error] ?? MESSAGES["1"] : null;

  return (
    <main className="flex min-h-full flex-1 items-center justify-center px-6 py-16">
      <div className="w-full max-w-sm">
        <div className="flex items-center gap-3">
          <SerenoLens className="h-9 w-9" />
          <span className="font-display text-2xl lowercase tracking-tight text-noite">
            sereno
          </span>
        </div>

        <h1 className="mt-10 text-3xl text-noite">Painel</h1>
        <p className="mt-2 text-sm text-noite/60">
          Acesso restrito à equipe. Entre com sua conta.
        </p>

        {message && (
          <div
            role="alert"
            className="mt-6 rounded-md border border-lente/30 bg-lente/5 px-4 py-3 text-sm text-lente"
          >
            {message}
          </div>
        )}

        <form action={loginAction} className="mt-8 space-y-5">
          <input type="hidden" name="redirectTo" value={redirectTo} />
          <div className="space-y-2">
            <label htmlFor="email" className="block text-sm font-medium text-noite/80">
              E-mail
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              className="w-full rounded-md border border-noite/15 bg-offwhite px-3 py-2.5 text-noite outline-none transition focus:border-noite/40 focus:ring-2 focus:ring-noite/10"
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="password" className="block text-sm font-medium text-noite/80">
              Senha
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              className="w-full rounded-md border border-noite/15 bg-offwhite px-3 py-2.5 text-noite outline-none transition focus:border-noite/40 focus:ring-2 focus:ring-noite/10"
            />
          </div>
          <button
            type="submit"
            className="w-full rounded-md bg-lente px-4 py-2.5 font-medium text-offwhite transition hover:bg-lente/90 focus:outline-none focus:ring-2 focus:ring-lente/40"
          >
            Entrar
          </button>
        </form>
      </div>
    </main>
  );
}
