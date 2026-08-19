import Image from "next/image";

import { cn } from "@/lib/utils";

/**
 * Seção "história da marca" da Sereno — por que óculos de bloqueio de luz azul.
 * Três capítulos em zigue-zague (foto esq / dir / esq no lg; no mobile a foto
 * vem antes do texto). O reveal ao rolar é 100% CSS (`scroll-reveal`,
 * globals.css): sem JS, a seção segue RSC; navegador sem suporte ou com
 * reduced-motion vê tudo estático e visível.
 *
 * NOTA (repositório de portfólio): a versão pública usa imagens de
 * demonstração em public/fotos/historia-*.jpg. A história pessoal e as fotos
 * originais da loja foram substituídas por conteúdo genérico de marca.
 */

type Capitulo = {
  titulo: string;
  texto: string;
  foto: { src: string; alt: string };
  /** Template das colunas no lg — literal completo (scanner do Tailwind). */
  colunas: string;
  /** Proporção do quadro + lado no zigue-zague (lg:order-last = foto à direita). */
  moldura: string;
  sizes: string;
};

const CAPITULOS: Capitulo[] = [
  {
    titulo: "A tela não desliga",
    texto:
      "A vida moderna terminou dentro de uma tela. À noite, quando o corpo devia estar desacelerando, os olhos ainda recebem a luz azul do celular, do notebook, da TV — o mesmo sinal que o cérebro lê como \"ainda é dia\". O sono demora, fica raso, e a conta chega na manhã seguinte.",
    foto: {
      src: "/fotos/historia-hospital.jpg",
      alt: "Imagem de demonstração da marca Sereno",
    },
    colunas: "lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]",
    moldura: "aspect-[3/4]",
    sizes: "(min-width: 1024px) 448px, 100vw",
  },
  {
    titulo: "O sono é o trabalho",
    texto:
      "É dormindo que o corpo se recompõe — memória, hormônio, reparo. Proteger o descanso não é luxo, é manutenção. A lente com filtro reduz a fração da luz que mais atrapalha o relógio biológico nas horas antes de deitar, sem transformar o ambiente numa penumbra.",
    foto: {
      src: "/fotos/historia-treino.jpg",
      alt: "Imagem de demonstração da marca Sereno",
    },
    colunas: "lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]",
    moldura: "aspect-[2/3] lg:order-last",
    sizes: "(min-width: 1024px) 448px, 100vw",
  },
  {
    titulo: "Uma rotina que fica",
    texto:
      "O que entra na vida como cuidado nas semanas difíceis costuma ficar por escolha. Colocar os óculos vira parte da noite: um gesto que avisa o corpo de que o dia acabou. A Sereno existe para deixar o mundo na luz certa quando ela mais importa.",
    foto: {
      src: "/fotos/historia-estadio.jpg",
      alt: "Imagem de demonstração da marca Sereno",
    },
    colunas: "lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]",
    moldura: "aspect-[3/4]",
    sizes: "(min-width: 1024px) 448px, 100vw",
  },
];

export function StorySection() {
  return (
    <section
      id="historia"
      aria-labelledby="historia-titulo"
      className="mx-auto w-full max-w-6xl px-6 py-20 sm:py-28"
    >
      <header className="scroll-reveal max-w-2xl">
        <h2
          id="historia-titulo"
          className="text-balance font-sans text-3xl font-semibold tracking-tight text-noite sm:text-4xl"
        >
          A luz certa, o descanso de volta.
        </h2>
        <p className="mt-4 text-pretty leading-relaxed text-noite/70">
          Por que uma marca inteira em torno de bloquear luz azul — e do sono
          que ela protege.
        </p>
      </header>

      <div className="mt-12 space-y-16 sm:mt-16 sm:space-y-24">
        {CAPITULOS.map((capitulo) => (
          <div
            key={capitulo.titulo}
            className={cn(
              "scroll-reveal grid items-center gap-10 lg:gap-16",
              capitulo.colunas,
            )}
          >
            <div
              className={cn(
                "relative overflow-hidden rounded-3xl border border-noite/10 shadow-[0_1px_0_rgba(22,39,59,0.04)]",
                capitulo.moldura,
              )}
            >
              <Image
                src={capitulo.foto.src}
                alt={capitulo.foto.alt}
                fill
                sizes={capitulo.sizes}
                className="object-cover"
              />
            </div>

            <div className="max-w-lg">
              {/* font-sans é obrigatório: o base CSS põe Marcellus em h1–h3
                  e fonte de marca não entra em título de seção comercial. */}
              <h3 className="font-sans text-xl font-semibold tracking-tight text-noite sm:text-2xl">
                {capitulo.titulo}
              </h3>
              <p className="mt-3 text-pretty leading-relaxed text-noite/70">
                {capitulo.texto}
              </p>
            </div>
          </div>
        ))}
      </div>

      <p className="scroll-reveal mt-14 text-center text-sm text-noite/70 sm:mt-16">
        O mundo na luz certa.
      </p>
    </section>
  );
}
