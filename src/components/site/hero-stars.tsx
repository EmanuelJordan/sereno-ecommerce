/**
 * Grão de estrelas do hero (decorativo). Pontos minúsculos de coordenadas
 * fixas e irregulares — nada de aleatório no render (SSR e client precisam
 * bater) e nada de estrela de 5 pontas. A opacidade do conjunto vem da CSS
 * var --estrelas (0 de dia → 1 na noite plena); o keyframe `twinkle` existe
 * em globals.css como reserva, mas por sobriedade nenhum ponto o usa.
 */

const ESTRELAS: ReadonlyArray<[x: number, y: number, r: number, o: number]> = [
  [36, 150, 1.2, 0.5],
  [76, 300, 1, 0.3],
  [112, 64, 1.2, 0.55],
  [168, 402, 1.1, 0.35],
  [243, 178, 1, 0.4],
  [296, 356, 1, 0.4],
  [338, 41, 1.4, 0.6],
  [401, 250, 1, 0.35],
  [476, 108, 1.1, 0.5],
  [519, 452, 1, 0.3],
  [548, 320, 1, 0.3],
  [605, 62, 1.5, 0.65],
  [662, 420, 1.2, 0.35],
  [688, 195, 1, 0.45],
  [742, 88, 1.2, 0.55],
  [804, 286, 1, 0.35],
  [858, 32, 1.3, 0.6],
  [919, 470, 1, 0.3],
  [926, 152, 1, 0.4],
  [983, 336, 1.1, 0.3],
  [1042, 74, 1.4, 0.7],
  [1074, 410, 1.1, 0.4],
  [1101, 224, 1, 0.45],
  [1163, 120, 1.2, 0.5],
  [1218, 24, 1, 0.6],
  [1235, 458, 1, 0.3],
  [1264, 300, 1.1, 0.35],
  [1329, 170, 1.3, 0.55],
  [1348, 388, 1.2, 0.35],
  [1394, 82, 1, 0.4],
];

export function HeroStars() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 1440 700"
      preserveAspectRatio="xMidYMid slice"
      className="pointer-events-none absolute inset-x-0 top-0 h-[70%] w-full text-offwhite will-change-[opacity]"
      style={{ opacity: "var(--estrelas)" }}
    >
      {ESTRELAS.map(([x, y, r, o]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill="currentColor" opacity={o} />
      ))}
    </svg>
  );
}
