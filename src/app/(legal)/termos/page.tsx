import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Termos de Uso — Sereno",
};

// Render dinâmico para receber o nonce da CSP por request (ver src/proxy.ts).
export const dynamic = "force-dynamic";

/**
 * Placeholder LGPD (Fase 0). O conteúdo jurídico definitivo será redigido
 * antes do lançamento. A página já existe para que o checkbox de
 * consentimento no cadastro/checkout tenha um destino desde o início.
 */
export default function TermosPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-24">
      <h1 className="text-4xl text-noite">Termos de Uso</h1>
      <p className="mt-6 text-sm leading-relaxed text-noite/60">
        Conteúdo em elaboração. Esta página conterá os termos de uso da loja
        Sereno antes do lançamento.
      </p>
    </main>
  );
}
