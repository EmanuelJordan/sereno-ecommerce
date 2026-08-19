import type { Metadata } from "next";
import Link from "next/link";

// Render dinâmico para receber o nonce da CSP por request (ver src/proxy.ts).
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Fale conosco — Sereno",
  description:
    "Canal de atendimento da Sereno: e-mail, prazo de resposta e acompanhamento de pedido.",
};

/**
 * Atendimento (link "Fale conosco" do footer).
 *
 * PENDÊNCIA DE GO-LIVE (Decreto 7.962/2013, art. 2º): antes de divulgar a loja,
 * adicionar aqui a identificação do fornecedor — nome empresarial/nome do
 * titular, CPF ou CNPJ e endereço físico. Os dados são do titular da conta e
 * ainda não foram fornecidos; não publicar placeholder.
 */
export default function ContatoPage() {
  return (
    <>
      <section className="bg-noite px-6 pb-14 pt-32 sm:pb-16 sm:pt-36">
        <div className="mx-auto max-w-3xl">
          <h1 className="font-sans text-3xl font-semibold tracking-tight text-offwhite sm:text-4xl">
            Fale conosco
          </h1>
          <p className="mt-3 text-offwhite/70">
            Canal direto com quem faz a Sereno.
          </p>
        </div>
      </section>

      <section className="px-6 py-12 sm:py-16">
        <div className="mx-auto max-w-3xl space-y-10">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-noite">
              E-mail
            </h2>
            <p className="mt-3 leading-relaxed text-noite/70">
              Escreva para{" "}
              <a
                href="mailto:contato@your-domain.example"
                className="font-medium text-lente underline-offset-4 hover:underline"
              >
                contato@your-domain.example
              </a>
              . Respondemos em até 1 dia útil, de segunda a sexta.
            </p>
          </div>

          <div>
            <h2 className="text-xl font-semibold tracking-tight text-noite">
              Sobre um pedido
            </h2>
            <p className="mt-3 leading-relaxed text-noite/70">
              Tenha o número do pedido em mãos (está no e-mail de confirmação).
              O status você consulta a qualquer momento em{" "}
              <Link
                href="/pedido"
                className="font-medium text-lente underline-offset-4 hover:underline"
              >
                acompanhar pedido
              </Link>
              .
            </p>
          </div>

          <div>
            <h2 className="text-xl font-semibold tracking-tight text-noite">
              Trocas e devoluções
            </h2>
            <p className="mt-3 leading-relaxed text-noite/70">
              Arrependimento de 7 dias e garantia de 90 dias contra defeito. O
              passo a passo completo está em{" "}
              <Link
                href="/trocas"
                className="font-medium text-lente underline-offset-4 hover:underline"
              >
                trocas e devoluções
              </Link>
              .
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
