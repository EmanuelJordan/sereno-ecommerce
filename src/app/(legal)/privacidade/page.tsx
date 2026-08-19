import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Política de Privacidade — Sereno",
};

// Render dinâmico para receber o nonce da CSP por request (ver src/proxy.ts).
export const dynamic = "force-dynamic";

/**
 * Placeholder LGPD (Fase 0). Descreverá como tratamos dados pessoais
 * (CPF, endereço, e-mail), a base legal, retenção e os direitos do titular.
 * Redação definitiva antes do lançamento.
 */
export default function PrivacidadePage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-24">
      <h1 className="text-4xl text-noite">Política de Privacidade</h1>
      <p className="mt-6 text-sm leading-relaxed text-noite/60">
        Conteúdo em elaboração. Esta página descreverá, conforme a LGPD, como a
        Sereno coleta, usa, armazena e protege os dados pessoais dos clientes.
      </p>
    </main>
  );
}
