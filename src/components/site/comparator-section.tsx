import { LensComparator } from "./lens-comparator";

/**
 * Seção do comparador: slider compacto à esquerda, texto à direita (pedido do
 * usuário — a coluna direita é o lugar dos textos dele). Os rótulos das
 * lentes vivem dentro do quadro, um em cada camada do slider (sem porcentagem
 * até o fornecedor confirmar os números por escrito).
 * Superfície BRANCA (sistema de superfícies alternadas — branco nas seções
 * de produto, areia nas humanas): o quadro do slider já é branco por dentro,
 * então ele funde na seção; o container ganhou um div interno porque o bg
 * precisa sangrar na largura toda.
 */
export function ComparatorSection() {
  return (
    <section id="comparador" className="w-full bg-white py-20 sm:py-28">
      <div className="mx-auto w-full max-w-6xl px-6">
        <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16">
          <div className="max-lg:order-last">
            <LensComparator />
            <p className="mt-4 text-center text-xs text-noite/70">
              arraste para comparar
            </p>
          </div>

          <div className="max-w-lg">
            <h2 className="text-balance font-sans text-3xl font-semibold tracking-tight text-noite sm:text-4xl">
              Duas lentes, um ritmo.
            </h2>
            <p className="mt-4 leading-relaxed text-noite/70">
              Arraste para comparar: a lente laranja acompanha o seu dia de
              telas; a vermelha prepara o corpo para dormir.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
