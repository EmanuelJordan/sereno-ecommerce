"use client";

import { useSyncExternalStore } from "react";

/**
 * Contagem de itens do carrinho compartilhada entre a navbar e as telas de
 * loja. O layout do site NÃO remonta em navegação SPA — o badge não pode
 * depender só do render do servidor, senão congelaria no valor da carga
 * inicial. Então toda resposta de /api/cart (que já vem recalculada do banco)
 * publica seu `itemCount` aqui. Nada é derivado no cliente: isto é um espelho
 * do que o servidor acabou de responder, nunca uma contagem própria.
 */

let contagem: number | null = null;
const inscritos = new Set<() => void>();

export function publishCartCount(itemCount: number): void {
  if (contagem === itemCount) return;
  contagem = itemCount;
  for (const notificar of inscritos) notificar();
}

function inscrever(notificar: () => void): () => void {
  inscritos.add(notificar);
  return () => {
    inscritos.delete(notificar);
  };
}

/** No servidor não há loja: cai sempre no valor inicial vindo do RSC. */
const semValor = () => null;

/** `inicial` vem do servidor; a última publicação do cliente prevalece. */
export function useCartCount(inicial: number): number {
  return useSyncExternalStore(inscrever, () => contagem, semValor) ?? inicial;
}
