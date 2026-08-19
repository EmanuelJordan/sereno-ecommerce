import { describe, expect, it } from "vitest";
import {
  clamp01,
  eclipse,
  layerOpacities,
  periodFromT,
  sceneVars,
  starsOpacity,
  sunPosition,
  tFromHour,
  tFromXPct,
  wrapVars,
} from "@/lib/circadian";
import { saoPauloHour } from "@/lib/dates";

/**
 * Matemática pura da cena sol→lua do hero. Os thresholds testados aqui são
 * contrato com hero-sky.tsx (períodos, janelas de fade, trilho do sol).
 */
describe("circadian", () => {
  it("clamp01 prende no intervalo [0,1]", () => {
    expect(clamp01(-0.5)).toBe(0);
    expect(clamp01(0.42)).toBe(0.42);
    expect(clamp01(1.5)).toBe(1);
  });

  it("tFromHour cobre as 24 horas nos 3 estados discretos", () => {
    for (const h of [6, 10, 16]) expect(tFromHour(h)).toBe(0.2);
    for (const h of [17, 18, 19]) expect(tFromHour(h)).toBe(0.55);
    for (const h of [20, 23, 0, 5]) expect(tFromHour(h)).toBe(0.95);
    // todo t inicial cai dentro do período que a hora sugere
    for (let h = 0; h < 24; h++) {
      const t = tFromHour(h);
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThanOrEqual(1);
      if (h >= 6 && h <= 16) expect(periodFromT(t)).toBe("dia");
      else if (h >= 17 && h <= 19) expect(periodFromT(t)).toBe("tarde");
      else expect(periodFromT(t)).toBe("noite");
    }
  });

  it("periodFromT respeita as fronteiras e clampa fora do range", () => {
    expect(periodFromT(0)).toBe("dia");
    expect(periodFromT(0.39)).toBe("dia");
    expect(periodFromT(0.4)).toBe("tarde");
    expect(periodFromT(0.74)).toBe("tarde");
    expect(periodFromT(0.75)).toBe("noite");
    expect(periodFromT(1)).toBe("noite");
    expect(periodFromT(-0.1)).toBe("dia");
    expect(periodFromT(1.2)).toBe("noite");
  });

  it("layerOpacities: crossfades centrados nas fronteiras de período", () => {
    expect(layerOpacities(0)).toEqual({ dia: 1, tarde: 1 });
    expect(layerOpacities(0.4).dia).toBeCloseTo(0.5, 5);
    expect(layerOpacities(0.52).dia).toBe(0);
    expect(layerOpacities(1).dia).toBe(0);
    expect(layerOpacities(0.63).tarde).toBe(1);
    expect(layerOpacities(0.75).tarde).toBeCloseTo(0.5, 5);
    expect(layerOpacities(0.87).tarde).toBe(0);
    // monotônicas não-crescentes e sempre em [0,1]
    let prev = layerOpacities(0);
    for (let t = 0.05; t <= 1.001; t += 0.05) {
      const cur = layerOpacities(t);
      expect(cur.dia).toBeLessThanOrEqual(prev.dia);
      expect(cur.tarde).toBeLessThanOrEqual(prev.tarde);
      for (const v of [cur.dia, cur.tarde]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
      prev = cur;
    }
  });

  it("sunPosition: arco pendendo para baixo no trilho, ventre no centro", () => {
    // pontas simétricas na parábola, ventre (y máximo) no meio do caminho
    expect(sunPosition(0)).toEqual({ x: 12, y: 47.56 });
    expect(sunPosition(0.5)).toEqual({ x: 50, y: 62 });
    expect(sunPosition(1)).toEqual({ x: 88, y: 47.56 });
    let prevX = -1;
    let prevY = Number.NEGATIVE_INFINITY;
    for (let t = 0; t <= 1.001; t += 0.05) {
      const { x, y } = sunPosition(t);
      expect(x).toBeGreaterThan(prevX);
      // desce até o ventre (y sobe), depois volta (y cai); sempre dentro do arco
      if (t <= 0.5) expect(y).toBeGreaterThanOrEqual(prevY);
      else expect(y).toBeLessThanOrEqual(prevY);
      expect(y).toBeGreaterThanOrEqual(47.56);
      expect(y).toBeLessThanOrEqual(62);
      prevX = x;
      prevY = y;
    }
  });

  it("wrapVars: lua sai pela direita, céu clareia, sol renasce pela esquerda", () => {
    const inicio = wrapVars(0);
    const fim = wrapVars(1);
    // extremos coincidem com as cenas de noite plena e dia pleno
    expect(inicio["--fade-dia"]).toBe("0");
    expect(inicio["--estrelas"]).toBe("1");
    expect(inicio["--sol-x"]).toBe("88%");
    expect(fim["--fade-dia"]).toBe("1");
    expect(fim["--estrelas"]).toBe("0");
    expect(fim["--sol-cor"]).toBe("1");
    expect(fim["--sol-x"]).toBe("12%");
    // no meio do wrap o disco está fora da tela (saindo ou entrando)
    for (const p of [0.4, 0.5, 0.6]) {
      const x = parseFloat(wrapVars(p)["--sol-x"] ?? "");
      expect(x > 100 || x < 0).toBe(true);
    }
    // céu clareia monotonicamente
    let prev = -1;
    for (let p = 0; p <= 1.001; p += 0.1) {
      const fadeDia = parseFloat(wrapVars(p)["--fade-dia"] ?? "");
      expect(fadeDia).toBeGreaterThanOrEqual(prev);
      prev = fadeDia;
    }
  });

  it("eclipse: inerte até t=0.7, crescente formado em t=1", () => {
    expect(eclipse(0)).toEqual({ shadow: -110, gold: 1 });
    expect(eclipse(0.7)).toEqual({ shadow: -110, gold: 1 });
    expect(eclipse(0.8).gold).toBeCloseTo(0.5, 5);
    expect(eclipse(0.9).gold).toBe(0);
    expect(eclipse(1)).toEqual({ shadow: -26, gold: 0 });
    // sombra avança e dourado apaga, ambos monotônicos
    let prev = eclipse(0.7);
    for (let t = 0.72; t <= 1.001; t += 0.02) {
      const cur = eclipse(t);
      expect(cur.shadow).toBeGreaterThanOrEqual(prev.shadow);
      expect(cur.gold).toBeLessThanOrEqual(prev.gold);
      prev = cur;
    }
  });

  it("starsOpacity: 0 de dia, 1 na noite plena", () => {
    expect(starsOpacity(0)).toBe(0);
    expect(starsOpacity(0.62)).toBe(0);
    expect(starsOpacity(0.76)).toBeCloseTo(0.5, 5);
    expect(starsOpacity(0.9)).toBe(1);
    expect(starsOpacity(1)).toBe(1);
  });

  it("tFromXPct é a inversa do trilho do sol, clampada", () => {
    expect(tFromXPct(12)).toBe(0);
    expect(tFromXPct(50)).toBeCloseTo(0.5, 5);
    expect(tFromXPct(88)).toBe(1);
    expect(tFromXPct(0)).toBe(0);
    expect(tFromXPct(100)).toBe(1);
    // ida e volta
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      expect(tFromXPct(sunPosition(t).x)).toBeCloseTo(t, 4);
    }
  });

  it("sceneVars entrega todas as chaves com unidade certa", () => {
    const dia = sceneVars(0);
    expect(Object.keys(dia).sort()).toEqual([
      "--eclipse",
      "--estrelas",
      "--fade-dia",
      "--fade-tarde",
      "--sol-cor",
      "--sol-x",
      "--sol-y",
    ]);
    expect(dia["--sol-x"]).toBe("12%");
    expect(dia["--sol-y"]).toBe("47.56%");
    expect(dia["--fade-dia"]).toBe("1");
    expect(dia["--estrelas"]).toBe("0");
    const noite = sceneVars(1);
    expect(noite["--fade-dia"]).toBe("0");
    expect(noite["--fade-tarde"]).toBe("0");
    expect(noite["--estrelas"]).toBe("1");
    expect(noite["--sol-cor"]).toBe("0");
    expect(noite["--eclipse"]).toBe("-26");
  });

  it("saoPauloHour converte UTC para o fuso de SP (UTC-3, h23)", () => {
    // 03:00 UTC = meia-noite em São Paulo → 0, nunca "24"
    expect(saoPauloHour(new Date(Date.UTC(2026, 0, 15, 3, 0)))).toBe(0);
    expect(saoPauloHour(new Date(Date.UTC(2026, 0, 15, 2, 59)))).toBe(23);
    expect(saoPauloHour(new Date(Date.UTC(2026, 0, 15, 12, 0)))).toBe(9);
    expect(saoPauloHour(new Date(Date.UTC(2026, 0, 15, 22, 30)))).toBe(19);
  });
});
