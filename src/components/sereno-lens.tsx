/**
 * Símbolo da marca: "A Lente do Entardecer".
 * Círculo em gradiente âmbar→vermelho (a cor exata da lente), cortado pela
 * linha do horizonte com fenda vazada (transparente, mostra o fundo).
 * Ao mesmo tempo um sol se pondo e a lente do óculos.
 *
 * Regra de ouro do brand book: apenas o "o" final de "sereno" vira lente.
 */
export function SerenoLens({
  size = 96,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={className}
      role="img"
      aria-label="Símbolo Sereno: lente do entardecer"
    >
      <defs>
        <linearGradient id="sereno-lens-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--color-ambar-de)" />
          <stop offset="100%" stopColor="var(--color-ambar-para)" />
        </linearGradient>
        {/* Máscara que abre a fenda vazada do horizonte */}
        <mask id="sereno-horizon">
          <rect x="0" y="0" width="100" height="100" fill="white" />
          <rect x="-6" y="47.5" width="112" height="5" fill="black" />
        </mask>
      </defs>
      <circle
        cx="50"
        cy="50"
        r="42"
        fill="url(#sereno-lens-grad)"
        mask="url(#sereno-horizon)"
      />
      {/* Traço do horizonte que ultrapassa o círculo, como no wordmark */}
      <rect x="2" y="48.75" width="96" height="2.5" fill="var(--color-lente)" />
    </svg>
  );
}
