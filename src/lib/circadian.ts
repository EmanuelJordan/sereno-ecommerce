/**
 * Matemática pura da cena "sol → lua" do hero (src/components/site/hero-sky.tsx).
 *
 * Tudo é função de um único parâmetro t ∈ [0, 1] — a posição do sol no arco:
 * t=0 é manhã plena, t=1 é noite fechada. O componente client só arrasta t;
 * cores, posições e opacidades saem daqui (testável sem DOM).
 */

export type Periodo = "dia" | "tarde" | "noite";

export function clamp01(t: number): number {
  return Math.min(1, Math.max(0, t));
}

/** Rampa linear clampada: 0 antes de `a`, 1 depois de `b`. */
function rampa(t: number, a: number, b: number): number {
  return clamp01((t - a) / (b - a));
}

/** Suavização cúbica (Hermite) — transições sem quina no fim do arco. */
function smoothstep(x: number): number {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
}

/** Arredonda para o DOM não receber caudas de ponto flutuante. */
function fix(n: number): number {
  return Number(n.toFixed(4));
}

/**
 * Estado inicial discreto pela hora local: manhã/tarde de trabalho caem no
 * meio do trecho de dia; fim de tarde no dourado; 20h–5h já abrem com a lua
 * alta (t=0.95, depois do sol já ter se posto atrás do arco).
 */
export function tFromHour(hour: number): number {
  if (hour >= 6 && hour <= 16) return 0.2;
  if (hour >= 17 && hour <= 19) return 0.55;
  return 0.95;
}

/** Período discreto (chip, data-ceu, aria): dia [0,0.4) · tarde [0.4,0.75) · noite [0.75,1]. */
export function periodFromT(t: number): Periodo {
  const c = clamp01(t);
  if (c < 0.4) return "dia";
  if (c < 0.75) return "tarde";
  return "noite";
}

/**
 * Opacidades das camadas de céu/foto empilhadas. A camada noite é a base
 * (opacity 1 fixa); só dia e tarde fazem fade — janelas de ±0.12 em torno
 * das fronteiras de período, para o crossfade acontecer centrado nelas.
 */
export function layerOpacities(t: number): { dia: number; tarde: number } {
  return {
    dia: fix(1 - rampa(t, 0.28, 0.52)),
    tarde: fix(1 - rampa(t, 0.63, 0.87)),
  };
}

/**
 * Altura do trilho CURVO em % da altura do container para um x em % da
 * largura: parábola simétrica pendendo para BAIXO, como um colar — ventre a
 * 62% no centro, pontas a ~42% (uns 9px de flecha no container de 44px).
 * O <path> do trilho em hero-sky.tsx desenha esta mesma curva; manter os
 * dois em sincronia.
 */
export function trackY(xPct: number): number {
  const u = xPct / 100;
  return fix(62 - 100 * (u - 0.5) ** 2);
}

/**
 * Posição do disco em % do TRILHO compacto sob a navbar (ver hero-sky.tsx):
 * x de 12% a 88% (folga para o anel de foco nas pontas), y na parábola do
 * arco. O disco nunca cruza texto nem a janela em arco: vive só ali.
 */
export function sunPosition(t: number): { x: number; y: number } {
  const c = clamp01(t);
  const x = fix(12 + 76 * c);
  return { x, y: trackY(x) };
}

/**
 * Morph de eclipse no trecho final (t ∈ [0.7, 1]):
 * - shadow: translateX (unidades do viewBox 120) do círculo de sombra dentro
 *   da mask do SVG — de -110 (fora do disco) a -26 (crescente formado);
 * - gold: opacidade da pele dourada sobre o disco perolado (1 → 0).
 */
export function eclipse(t: number): { shadow: number; gold: number } {
  const c = clamp01(t);
  if (c <= 0.7) return { shadow: -110, gold: 1 };
  return {
    shadow: fix(-110 + 84 * smoothstep((c - 0.7) / 0.3)),
    gold: fix(1 - rampa(c, 0.7, 0.9)),
  };
}

/** Estrelas surgem junto com o anoitecer e chegam plenas antes de t=1. */
export function starsOpacity(t: number): number {
  return fix(rampa(t, 0.62, 0.9));
}

/** Inversa de x(t) — converte a posição horizontal do ponteiro (em % do trilho) em t. */
export function tFromXPct(xPct: number): number {
  return clamp01((xPct - 12) / 76);
}

/**
 * Volta da lua ao amanhecer no ciclo automático (p ∈ [0,1]): o disco sai pela
 * borda direita, o céu clareia por interpolação numérica entre a cena de t=1
 * e a de t=0, e o sol renasce pela borda esquerda — sem salto visível.
 */
export function wrapVars(p: number): Record<string, string> {
  const c = clamp01(p);
  const noite = sceneVars(1);
  const dia = sceneVars(0);
  const mix = smoothstep(c);
  const out: Record<string, string> = {};
  for (const [chave, valorNoite] of Object.entries(noite)) {
    const de = parseFloat(valorNoite);
    const para = parseFloat(dia[chave] ?? valorNoite);
    const unidade = valorNoite.endsWith("%") ? "%" : "";
    out[chave] = `${fix(de + (para - de) * mix)}${unidade}`;
  }
  // Trajeto do disco: sai do trilho pela direita (88% → 124%, clipado pelo
  // container), teleporta e entra pela esquerda (−36% → 12%) — sempre preso
  // à parábola do arco, seguindo a continuação natural da curva nas pontas.
  const x = c < 0.5 ? fix(88 + 72 * c) : fix(-36 + 96 * (c - 0.5));
  out["--sol-x"] = `${x}%`;
  out["--sol-y"] = `${trackY(x)}%`;
  return out;
}

/**
 * Todas as CSS vars da cena, prontas para aplicar no root (style do SSR e
 * flush por frame no client). Manter as chaves em sincronia com hero-sky.tsx.
 */
export function sceneVars(t: number): Record<string, string> {
  const { x, y } = sunPosition(t);
  const { dia, tarde } = layerOpacities(t);
  const { shadow, gold } = eclipse(t);
  return {
    "--sol-x": `${x}%`,
    "--sol-y": `${y}%`,
    "--fade-dia": String(dia),
    "--fade-tarde": String(tarde),
    "--estrelas": String(starsOpacity(t)),
    "--sol-cor": String(gold),
    "--eclipse": String(shadow),
  };
}
