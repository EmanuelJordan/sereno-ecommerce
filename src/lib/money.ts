/**
 * Dinheiro na Sereno é SEMPRE representado em centavos inteiros (BRL).
 * Nunca usar float para valores monetários — arredondamento de ponto
 * flutuante corrompe totais de pedido. Toda aritmética acontece em centavos;
 * a formatação para exibição fica isolada aqui.
 */

/** Formata centavos como moeda brasileira. Ex.: 24990 → "R$ 249,90". */
export function formatBRL(cents: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(cents / 100);
}

/**
 * Divide um total em N parcelas inteiras (em centavos), colocando o resto
 * na primeira parcela para que a soma feche exatamente com o total.
 * Ex.: parcelar(10000, 3) → [3334, 3333, 3333].
 */
export function splitInstallments(
  totalCents: number,
  installments: number,
): number[] {
  if (installments < 1) throw new Error("installments deve ser >= 1");
  const base = Math.floor(totalCents / installments);
  const remainder = totalCents - base * installments;
  return Array.from({ length: installments }, (_, i) =>
    i === 0 ? base + remainder : base,
  );
}
