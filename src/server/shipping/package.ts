/**
 * Especificação física da embalagem de envio de 1 óculos Sereno (com estojo).
 * Fonte única consumida pela cotação do carrier real (Melhor Envio) para pedir
 * preço/prazo à transportadora. O carrier precisa de peso + dimensões; o resto
 * da aplicação só conhece CEP + subtotal.
 *
 * As dimensões do PRODUTO (sem a caixa) são 7×20×16 cm; a caixa de envio é um
 * pouco maior. Ajuste os números AQUI (é o único lugar) quando pesar/medir uma
 * embalagem real pronta — em especial o peso, que hoje é uma estimativa segura.
 *
 * ⚠ v1 cota UM pacote independentemente da quantidade de itens: a interface de
 * cotação só recebe CEP + subtotal, não o nº de itens (mesmo comportamento da
 * tabela atual). Pedidos com muitas unidades podem sair levemente subcotados;
 * quando isso virar relevante, passar a quantidade pela interface e escalar aqui.
 */
export const PACKAGE_SPEC = {
  /** Peso total da embalagem pronta, em kg (estimativa segura até pesar de verdade). */
  weightKg: 0.5,
  heightCm: 7,
  widthCm: 20,
  lengthCm: 16,
} as const;
