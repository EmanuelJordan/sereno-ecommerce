"use client";

import Image from "next/image";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";

import {
  clamp01,
  periodFromT,
  sceneVars,
  tFromHour,
  wrapVars,
  type Periodo,
} from "@/lib/circadian";
import { cn } from "@/lib/utils";
import { HeroStars } from "./hero-stars";
import { MoonIcon, SunIcon, SunsetIcon } from "./icons";

/**
 * Cena "manhã → tarde → noite" do hero: o céu deriva sozinho num ciclo
 * automático lento que parte do período da hora local; no fim do ciclo o céu
 * clareia de volta ao amanhecer por interpolação (wrapVars), sem salto. Na
 * base da cena vivem três bolinhas de fase; a do momento ATIVO se
 * transforma no astro correspondente (sol radiante, poente, lua — mesma
 * linguagem de luz do antigo disco) e clicar salta para o momento escolhido
 * com um sweep suave pelo caminho (ir de dia a noite atravessa o poente).
 * Elas substituíram o disco de sol/lua arrastável e seu trilho (pedido do
 * usuário, 04/08/2026); a cena pausa após o clique e retoma a deriva depois
 * de um tempo.
 *
 * Arquitetura herdada do lens-comparator: o estado contínuo vive em CSS vars
 * aplicadas direto no DOM via rAF — sem setState por frame. React só
 * re-renderiza quando o PERÍODO discreto muda (foto + data-ceu + bolinha
 * ativa), e o `data-ceu` alimenta as variantes `group-data-[ceu=claro]:` do
 * texto (a navbar não participa: o zênite do céu de dia permanece escuro de
 * propósito para a pill translúcida seguir legível).
 *
 * A matemática (opacidades, estrelas, wrap) está em src/lib/circadian.ts —
 * as vars do antigo disco (--sol-x/--sol-y/--eclipse/--sol-cor) continuam
 * saindo de lá (lib pura, testada), só não têm mais consumidor no DOM. Com
 * prefers-reduced-motion a deriva não roda e o clique salta direto, sem sweep.
 */

const CICLO_MS = 40_000; // ciclo automático completo (pedido do usuário)
const FRACAO_WRAP = 0.12; // trecho extra do ciclo em que o céu volta ao amanhecer
const RETOMADA_MS = 8_000; // deriva retoma depois deste tempo sem interação
const SWEEP_MS = 900; // duração do sweep ao clicar numa bolinha de fase

const FOTOS: Record<Periodo, { src: string; alt: string }> = {
  dia: {
    src: "/fotos/hero-dia.jpg",
    alt: "Pessoa usando óculos Sereno num jardim, à luz do dia",
  },
  tarde: {
    src: "/fotos/hero-tarde.jpg",
    alt: "Pessoa de perfil com óculos Sereno de lente âmbar no fim da tarde",
  },
  noite: {
    src: "/fotos/hero-noite.jpg",
    alt: "Pessoa com óculos Sereno de lente laranja, prontos para a noite",
  },
};

/*
  Céus por período — gradientes ESTÁTICOS empilhados (noite é a base opaca;
  tarde e dia fazem fade via var). Só opacity anima: composição em GPU, os
  gradientes nunca são recalculados. Tons derivados dos tokens da marca:
  o zênite do dia é noite+azul (céu de grande altitude) e o entardecer é o
  mesmo brilho âmbar do hero anterior.

  TODOS terminam em NÉVOA (#eef1f2, token --color-nevoa): a vitrine logo
  abaixo é superfície névoa (pedido do usuário, 05/08/2026 — antes era
  branca), então o céu encontra o horizonte nessa cor, em qualquer período —
  sem linha de emenda e sem overlay por cima. As caudas usam vários stops em
  curva suave (aperto nas pontas) para não haver quina perceptível onde o
  horizonte começa; a da noite passa por azuis acinzentados de bruma que
  neutralizam até a névoa, a da tarde por malvas e rosas de poente antes de
  o brilho âmbar radial completá-la. Na tarde, um véu cor-de-névoa por cima
  dos últimos ~18% apaga o âmbar rente ao chão (o radial é centrado abaixo
  da seção e chegaria tingido à borda). Versão que terminava em areia:
  commit c8ea71c; em branco: commit anterior a este.
*/
const CEU_NOITE =
  "linear-gradient(180deg, #0f1c2b 0%, #16273b 38%, #23405a 58%, #2e4a64 66%, #42607c 73%, #63819b 79%, #8fa5b2 85%, #ccd4d8 90%, #eef1f2 95%, #eef1f2 100%)";
const CEU_TARDE =
  "linear-gradient(180deg, rgba(238,241,242,0) 82%, rgba(238,241,242,0.3) 90%, rgba(238,241,242,0.75) 96%, #eef1f2 100%), radial-gradient(64rem 38rem at 50% 112%, rgba(232,147,58,0.62) 0%, rgba(217,64,47,0.22) 55%, transparent 100%), linear-gradient(180deg, rgba(117,197,222,0.12) 0%, rgba(117,197,222,0) 45%), linear-gradient(180deg, #16273b 0%, #16273b 36%, #243a52 55%, #3c4d66 66%, #615f77 74%, #8f8283 81%, #c0aea3 87%, #ece4dd 93%, #eef1f2 100%)";
const CEU_DIA =
  "linear-gradient(180deg, #2a4a60 0%, #45768c 30%, #75c5de 58%, #b9dde3 78%, #e6f2f4 90%, #eef1f2 100%)";

/*
  As fotos NÃO acompanham o fade contínuo do céu: blend de gradientes é
  elegante, mas duas fotografias semi-transparentes parecem erro de dupla
  exposição se o sol estacionar no meio do crossfade. A foto ativa troca de
  forma discreta com o período (fade curto de opacidade via classe).
*/
const ORDEM_FOTOS: readonly Periodo[] = ["noite", "tarde", "dia"];

/**
 * Fases do ciclo: o t de destino de cada momento são os mesmos
 * valores-âncora de tFromHour (circadian.ts), todos fora das janelas de
 * crossfade dos céus. Glifos no traço fino da casa (icons.tsx, os mesmos do
 * comparador); a cor só acende no momento ativo. Iterações recusadas pelo
 * usuário: ícones em círculos com borda, discos sólidos de gradiente ("cara
 * de IA") e glifo + bolinhas soltas ("site antigo").
 */
const FASES: {
  periodo: Periodo;
  rotulo: string;
  t: number;
  Icone: ComponentType<{ size?: number; className?: string }>;
  corAtiva: string;
}[] = [
  { periodo: "dia", rotulo: "Dia", t: 0.2, Icone: SunIcon, corAtiva: "text-ambar-de" },
  { periodo: "tarde", rotulo: "Pôr do sol", t: 0.55, Icone: SunsetIcon, corAtiva: "text-ambar-para" },
  { periodo: "noite", rotulo: "Noite", t: 0.95, Icone: MoonIcon, corAtiva: "text-noite/80" },
];

interface HeroSkyProps {
  /** Posição inicial do sol (calculada no servidor pela hora de São Paulo). */
  t0: number;
  /** Copy estática (título, parágrafo, CTA) renderizada como RSC. */
  children: ReactNode;
}

export function HeroSky({ t0, children }: HeroSkyProps) {
  const rootRef = useRef<HTMLElement>(null);
  // u ∈ [0, 1+FRACAO_WRAP): [0,1] é a cena normal; o excedente é o wrap.
  const uRef = useRef(clamp01(t0));
  const frameRef = useRef<number | null>(null);
  const sweepRef = useRef<number | null>(null);
  // Começa "no passado" para a deriva já nascer andando.
  const ultimaInteracaoRef = useRef(-RETOMADA_MS);
  const [periodo, setPeriodo] = useState<Periodo>(() => periodFromT(t0));
  const [montarTodas, setMontarTodas] = useState(false);

  const periodoInicial = periodFromT(t0);

  /** Aplica a cena de uRef no DOM (vars) e sincroniza o período discreto. */
  const flushCena = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const u = uRef.current;
    const noWrap = u > 1;
    const vars = noWrap ? wrapVars((u - 1) / FRACAO_WRAP) : sceneVars(u);
    for (const [nome, valor] of Object.entries(vars)) {
      root.style.setProperty(nome, valor);
    }
    const atual: Periodo = noWrap
      ? (u - 1) / FRACAO_WRAP < 0.5
        ? "noite"
        : "dia"
      : periodFromT(u);
    // Re-render mínimo: só quando o período discreto muda (foto + data-ceu
    // + bolinha ativa).
    setPeriodo((anterior) => (anterior === atual ? anterior : atual));
  }, []);

  /** Um flush por frame, para gestos fora da deriva (drag, teclado, mount). */
  const agendarFlush = useCallback(() => {
    if (frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      flushCena();
    });
  }, [flushCena]);

  useEffect(() => {
    // Monta as duas fotos restantes fora do caminho crítico, depois do
    // primeiro paint (a inicial já nasceu eager no SSR), e refina o período
    // pela hora LOCAL do visitante — só salta se divergir do calculado em
    // São Paulo (visitante no exterior).
    const montagem = requestAnimationFrame(() => setMontarTodas(true));
    const tLocal = tFromHour(new Date().getHours());
    if (periodFromT(tLocal) !== periodFromT(clamp01(uRef.current))) {
      uRef.current = tLocal;
      agendarFlush();
    }
    return () => {
      cancelAnimationFrame(montagem);
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      if (sweepRef.current !== null) cancelAnimationFrame(sweepRef.current);
    };
  }, [agendarFlush]);

  useEffect(() => {
    // Deriva automática: o ciclo anda sozinho, pausando com hover/foco/gesto
    // e retomando após RETOMADA_MS. Desligada com prefers-reduced-motion.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let anterior = performance.now();
    let id = requestAnimationFrame(function tick(agora) {
      // dt limitado para a volta de uma aba em segundo plano não teleportar o sol
      const dt = Math.min(agora - anterior, 100);
      anterior = agora;
      if (agora - ultimaInteracaoRef.current >= RETOMADA_MS) {
        const alcance = 1 + FRACAO_WRAP;
        uRef.current = (uRef.current + (dt / CICLO_MS) * alcance) % alcance;
        flushCena();
      }
      id = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, [flushCena]);

  /**
   * Sweep suave até o t da fase: anda pelo caminho (dia → noite atravessa o
   * poente), segura a deriva durante o gesto e a deixa retomar RETOMADA_MS
   * depois. Com reduced-motion o salto é direto, sem animação.
   */
  function irParaPeriodo(alvo: Periodo) {
    const fase = FASES.find((f) => f.periodo === alvo);
    if (!fase) return;
    if (sweepRef.current !== null) cancelAnimationFrame(sweepRef.current);
    ultimaInteracaoRef.current = performance.now();

    // Clique no meio do wrap: parte da ponta visualmente mais próxima.
    const u = uRef.current;
    const inicio = u > 1 ? ((u - 1) / FRACAO_WRAP < 0.5 ? 1 : 0) : u;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      uRef.current = fase.t;
      agendarFlush();
      return;
    }

    const partida = performance.now();
    sweepRef.current = requestAnimationFrame(function passo(agora) {
      const p = Math.min((agora - partida) / SWEEP_MS, 1);
      const suave = p * p * (3 - 2 * p); // smoothstep, como no resto da cena
      uRef.current = inicio + (fase.t - inicio) * suave;
      ultimaInteracaoRef.current = agora;
      flushCena();
      sweepRef.current = p < 1 ? requestAnimationFrame(passo) : null;
    });
  }

  return (
    <section
      ref={rootRef}
      data-ceu={periodo === "dia" ? "claro" : "escuro"}
      style={sceneVars(t0) as React.CSSProperties}
      className="group relative overflow-hidden bg-noite"
    >
      {/* Céu: três gradientes fixos, só a opacidade das camadas dia/tarde
          anima — will-change promove cada uma a layer própria para o fade
          por frame não re-rasterizar a tela inteira. */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0" style={{ background: CEU_NOITE }} />
        <div
          className="absolute inset-0 will-change-[opacity]"
          style={{ opacity: "var(--fade-tarde)", background: CEU_TARDE }}
        />
        <div
          className="absolute inset-0 will-change-[opacity]"
          style={{ opacity: "var(--fade-dia)", background: CEU_DIA }}
        />
      </div>

      <HeroStars />

      {/* Conteúdo: copy à esquerda (z-30), janela em arco à direita (z-20).
          O padding-top limpa a navbar e o trilho. Mobile empilha. */}
      <div className="relative mx-auto grid w-full max-w-6xl grid-cols-1 items-center gap-12 px-6 pb-32 pt-40 sm:px-10 lg:min-h-[92svh] lg:grid-cols-2 lg:gap-14 lg:pb-28 lg:pt-44">
        <div className="relative z-30 max-w-xl motion-safe:animate-fade-up">
          {children}
        </div>

        <div className="relative z-20 mx-auto w-[75%] max-w-xs justify-self-center lg:w-full lg:max-w-[26rem] lg:justify-self-end">
          <div
            role="img"
            aria-label={FOTOS[periodo].alt}
            className="relative aspect-[3/4] overflow-hidden rounded-b-3xl rounded-t-full shadow-[0_24px_60px_rgba(15,28,43,0.35)] ring-1 ring-offwhite/15"
          >
            {ORDEM_FOTOS.map((p) => {
              const inicial = p === periodoInicial;
              if (!montarTodas && !inicial) return null;
              return (
                <div
                  key={p}
                  aria-hidden
                  className={cn(
                    "absolute inset-0 transition-opacity duration-500 ease-out",
                    p === periodo ? "opacity-100" : "opacity-0",
                  )}
                >
                  <Image
                    src={FOTOS[p].src}
                    alt=""
                    fill
                    sizes="(min-width: 1024px) 26rem, (min-width: 480px) 20rem, 75vw"
                    className="object-cover"
                    loading={inicial ? "eager" : "lazy"}
                    fetchPriority={inicial ? "high" : "auto"}
                    decoding={inicial ? undefined : "async"}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Fases na base do giro: pílula segmentada na linguagem da casa (a
          navbar e o handle do comparador também são pílulas de sombra
          suave). Os três glifos ficam sempre visíveis; o ativo ganha um chip
          branco e a cor do momento, os demais esperam em cinza. A base do
          céu termina em névoa em qualquer período, então a pílula lê sempre
          sobre o mesmo fundo. */}
      <div
        role="group"
        aria-label="Escolher o momento do dia"
        className="absolute bottom-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-noite/10 bg-white/60 p-1.5 shadow-[0_10px_30px_-12px_rgba(22,39,59,0.25)] backdrop-blur-sm lg:bottom-4"
      >
        {FASES.map((fase) => (
          <button
            key={fase.periodo}
            type="button"
            aria-label={fase.rotulo}
            aria-pressed={periodo === fase.periodo}
            onClick={() => irParaPeriodo(fase.periodo)}
            className={cn(
              "grid size-12 place-items-center rounded-full transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-noite/60",
              periodo === fase.periodo
                ? cn(
                    "bg-white shadow-[0_2px_10px_rgba(22,39,59,0.14)] ring-1 ring-noite/5",
                    fase.corAtiva,
                  )
                : "text-noite/35 hover:text-noite/70",
            )}
          >
            <fase.Icone size={20} />
          </button>
        ))}
      </div>
    </section>
  );
}
