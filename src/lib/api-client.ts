/**
 * Cliente fino das rotas `/api` para componentes client do site público.
 *
 * As rotas já embutem origin-check, rate limit e os cookies httpOnly de
 * carrinho/sessão — daqui só precisamos de fetch same-origin com JSON e do
 * envelope `{ ok, data | error }` (src/lib/api-response.ts) traduzido num
 * resultado tipado. Nenhum valor monetário é enviado: o servidor recalcula
 * preço, frete, desconto e total sempre.
 */

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; code: string; message: string };

export async function apiFetch<T>(
  path: string,
  init?: Omit<RequestInit, "body"> & { body?: unknown },
): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      credentials: "same-origin",
      headers: {
        ...(init?.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...init?.headers,
      },
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    return { ok: false, status: 0, code: "network", message: "Falha de conexão." };
  }

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    return { ok: false, status: res.status, code: "network", message: "Resposta inválida." };
  }

  const envelope = json as
    | { ok: true; data: T }
    | { ok: false; error?: { code?: string; message?: string } };

  if (envelope.ok) return { ok: true, data: envelope.data };
  return {
    ok: false,
    status: res.status,
    code: envelope.error?.code ?? "unknown",
    message: envelope.error?.message ?? "Erro inesperado.",
  };
}

/**
 * Mensagens pt-BR por código de erro do backend, para a UI de compra.
 * Códigos não mapeados caem no `fallback` (a mensagem do servidor costuma ser
 * técnica demais para o cliente final).
 */
const ERROR_MESSAGES: Record<string, string> = {
  network: "Sem conexão. Verifique sua internet e tente de novo.",
  rate_limited: "Muitas tentativas seguidas. Aguarde um instante e tente de novo.",
  validation_error: "Confira os campos destacados e tente de novo.",
  variant_not_found: "Este modelo não está mais disponível.",
  insufficient_stock: "Não há estoque suficiente para essa quantidade.",
  quantity_limit: "Quantidade máxima por item atingida.",
  item_not_found: "Este item não está mais no carrinho.",
  cart_not_found: "Seu carrinho expirou. Adicione os itens novamente.",
  cart_empty: "Seu carrinho está vazio.",
  coupon_not_found: "Cupom não encontrado.",
  coupon_not_active: "Cupom indisponível ou expirado.",
  coupon_min_order: "O subtotal ainda não atinge o mínimo deste cupom.",
  coupon_limit_reached: "Este cupom atingiu o limite de usos.",
  coupon_first_order_only: "Este cupom vale apenas na primeira compra.",
  invalid_cep: "CEP inválido. Confira e tente de novo.",
  shipping_unavailable: "Não entregamos neste CEP no momento.",
  shipping_method_unavailable:
    "O frete escolhido não está mais disponível — recalcule o frete.",
  item_unavailable:
    "Um item do carrinho ficou indisponível. Revise o carrinho antes de continuar.",
  payment_declined: "Pagamento recusado. Revise os dados ou tente outro método.",
  payment_provider_error:
    "Não conseguimos iniciar o pagamento. Tente de novo em instantes.",
  card_tokenization_failed:
    "Não foi possível validar o cartão. Confira os dados e tente de novo.",
  charge_invalid:
    "CPF e telefone com DDD são obrigatórios para este pagamento.",
  order_not_found: "Pedido não encontrado para este e-mail.",
};

export function errorMessage(code: string, fallback = "Algo deu errado. Tente de novo."): string {
  return ERROR_MESSAGES[code] ?? fallback;
}
