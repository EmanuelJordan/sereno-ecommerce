import type { Metadata } from "next";
import Link from "next/link";

// Render dinâmico para receber o nonce da CSP por request (ver src/proxy.ts).
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Trocas e devoluções — Sereno",
  description:
    "Como funcionam trocas, devoluções e arrependimento na Sereno. Direito de arrependimento de 7 dias e garantia legal de 90 dias.",
};

/** Política de trocas (link "Trocas e devoluções" do footer — Decreto 7.962/CDC). */
export default function TrocasPage() {
  return (
    <>
      <section className="bg-noite px-6 pb-14 pt-32 sm:pb-16 sm:pt-36">
        <div className="mx-auto max-w-3xl">
          <h1 className="font-sans text-3xl font-semibold tracking-tight text-offwhite sm:text-4xl">
            Trocas e devoluções
          </h1>
          <p className="mt-3 text-offwhite/70">
            Mudou de ideia ou chegou algo errado? Resolvemos por e-mail, sem
            burocracia.
          </p>
        </div>
      </section>

      <section className="px-6 py-12 sm:py-16">
        <div className="mx-auto max-w-3xl space-y-10">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-noite">
              Arrependimento: até 7 dias
            </h2>
            <p className="mt-3 leading-relaxed text-noite/70">
              Você tem até 7 dias corridos depois de receber o pedido para
              desistir da compra, como garante o artigo 49 do Código de Defesa
              do Consumidor. Não precisa justificar. Devolvemos tudo o que você
              pagou, incluindo o frete, pelo mesmo meio de pagamento.
            </p>
          </div>

          <div>
            <h2 className="text-xl font-semibold tracking-tight text-noite">
              Defeito de fabricação: 90 dias
            </h2>
            <p className="mt-3 leading-relaxed text-noite/70">
              Todo óculos da Sereno tem garantia legal de 90 dias contra defeito
              de fabricação. Apareceu qualquer problema nesse período, escreva
              para a gente: resolvemos com troca, conserto ou devolução do
              valor, nos prazos que a lei define.
            </p>
          </div>

          <div>
            <h2 className="text-xl font-semibold tracking-tight text-noite">
              Como pedir
            </h2>
            <p className="mt-3 leading-relaxed text-noite/70">
              Mande um e-mail para{" "}
              <a
                href="mailto:contato@your-domain.example"
                className="font-medium text-lente underline-offset-4 hover:underline"
              >
                contato@your-domain.example
              </a>{" "}
              com o número do pedido e o motivo. Respondemos em até 1 dia útil
              com o passo a passo e o código de postagem. O envio da devolução
              não tem custo para você.
            </p>
          </div>

          <div>
            <h2 className="text-xl font-semibold tracking-tight text-noite">
              Estado do produto e prazos de estorno
            </h2>
            <p className="mt-3 leading-relaxed text-noite/70">
              Na devolução por arrependimento, o óculos precisa voltar completo,
              com estojo e flanela, sem marcas de uso. Experimentar em casa,
              claro, pode. O estorno no cartão aparece conforme o prazo do seu
              banco, normalmente em até duas faturas; no Pix, devolvemos para a
              conta de origem em poucos dias úteis.
            </p>
          </div>

          <p className="text-sm text-noite/60">
            Dúvida sobre um pedido em andamento?{" "}
            <Link
              href="/pedido"
              className="font-medium text-lente underline-offset-4 hover:underline"
            >
              Acompanhe por aqui
            </Link>{" "}
            ou{" "}
            <Link
              href="/contato"
              className="font-medium text-lente underline-offset-4 hover:underline"
            >
              fale conosco
            </Link>
            .
          </p>
        </div>
      </section>
    </>
  );
}
