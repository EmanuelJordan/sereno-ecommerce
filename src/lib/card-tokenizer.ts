/**
 * Tokenização de cartão no BROWSER (client-safe — sem imports de servidor).
 *
 * Segurança (D7/PCI SAQ-A): o PAN sai daqui direto para o gateway de
 * tokenização da Appmax via HTTPS e NUNCA passa pelo nosso servidor, URL,
 * storage ou logs. A chamada é a mesma que o Appmax JS faz por baixo
 * (a integração Appmax): `POST {gateway}/v1/payments/tokenize` com o header
 * `external-id` da instalação (identificador publicável — não é credencial).
 * A resposta traz só o token opaco, que aí sim viaja no corpo do checkout.
 *
 * REGRA DURA: nenhuma mensagem de erro deste módulo pode interpolar entrada ou
 * resposta — corpo de erro da CDN pode ecoar dados do cartão.
 */

export interface CardTokenizeInput {
  number: string;
  cvv: string;
  /** Formato MM/AA (como o campo mascarado do form entrega). */
  expiry: string;
  holder: string;
}

export class CardTokenizationError extends Error {
  readonly code = "card_tokenization_failed";
  constructor() {
    // Mensagem FIXA de propósito — nunca anexar detalhes da requisição/resposta.
    super("Não foi possível validar o cartão.");
    this.name = "CardTokenizationError";
  }
}

/**
 * Tokeniza contra o gateway da Appmax. Qualquer falha (rede, timeout, não-2xx,
 * resposta sem token) vira `CardTokenizationError` sem nenhum dado sensível.
 */
export async function tokenizeCardAppmax(
  input: CardTokenizeInput,
  cfg: { tokenizeUrl: string; externalId: string },
  timeoutMs = 10_000,
): Promise<string> {
  const [month, year] = input.expiry.split("/");
  const body = {
    payment_data: {
      credit_card: {
        number: input.number.replace(/\D/g, ""),
        cvv: input.cvv,
        expiration_month: month ?? "",
        // O form usa MM/AA; a API espera 4 dígitos (mesmo shape da rota
        // server-side validada no sandbox em 2026-08-04).
        expiration_year: year && year.length === 2 ? `20${year}` : (year ?? ""),
        holder_name: input.holder.trim(),
      },
    },
  };

  let response: Response;
  try {
    response = await fetch(`${cfg.tokenizeUrl.replace(/\/+$/, "")}/v1/payments/tokenize`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "external-id": cfg.externalId,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new CardTokenizationError();
  }

  if (!response.ok) throw new CardTokenizationError();

  let token: unknown;
  try {
    const parsed = (await response.json()) as { data?: { token?: unknown } };
    token = parsed?.data?.token;
  } catch {
    throw new CardTokenizationError();
  }
  if (typeof token !== "string" || !token) throw new CardTokenizationError();
  return token;
}

/**
 * Tokenizador do MockPaymentProvider (dev/testes): final 0002 recusa, qualquer
 * outro aprova. Movido de card-fields.tsx — a convenção é do provider mock.
 */
export function tokenizeCardMock(number: string): string {
  const digits = number.replace(/\D/g, "");
  return digits.endsWith("0002") ? "tok_declined" : "tok_approved";
}
