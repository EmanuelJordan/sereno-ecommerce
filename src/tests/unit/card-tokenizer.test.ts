import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CardTokenizationError,
  tokenizeCardAppmax,
  tokenizeCardMock,
} from "@/lib/card-tokenizer";

/**
 * Tokenização no browser (D7): o PAN vai DIRETO à CDN da Appmax. Além do
 * contrato feliz, esta suíte trava a regra de segurança mais importante do
 * módulo: NENHUMA falha pode ecoar dados do cartão na mensagem de erro.
 */

const CFG = {
  tokenizeUrl: "https://scripts.sandboxappmax.com.br",
  externalId: "37bb0791-ee0b-457d-860c-186e32978bcd",
};

const INPUT = {
  number: "4000 0000 0000 0010",
  cvv: "123",
  expiry: "12/28",
  holder: "  Marina Costa ",
};

// Token SINTÉTICO no formato real (32 hex) — nunca usar valores capturados do
// gateway em fixture, nem de sandbox (higiene de segredo + gitleaks limpo).
function okResponse(token = "feedfacefeedfacefeedfacefeedface") {
  return new Response(JSON.stringify({ data: { token } }), { status: 200 });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("tokenizeCardAppmax", () => {
  it("chama {cdn}/v1/payments/tokenize com header external-id e campos derivados", async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse());
    vi.stubGlobal("fetch", fetchMock);

    const token = await tokenizeCardAppmax(INPUT, CFG);
    expect(token).toBe("feedfacefeedfacefeedfacefeedface");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(
      "https://scripts.sandboxappmax.com.br/v1/payments/tokenize",
    );
    expect(init.headers["external-id"]).toBe(CFG.externalId);
    const body = JSON.parse(init.body);
    expect(body.payment_data.credit_card).toEqual({
      number: "4000000000000010", // máscara removida
      cvv: "123",
      expiration_month: "12",
      expiration_year: "2028", // MM/AA → ano de 4 dígitos
      holder_name: "Marina Costa", // trim
    });
  });

  it("normaliza barra final da CDN (URL limpa)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse());
    vi.stubGlobal("fetch", fetchMock);
    await tokenizeCardAppmax(INPUT, { ...CFG, tokenizeUrl: `${CFG.tokenizeUrl}/` });
    expect(fetchMock.mock.calls[0]![0]).toBe(
      "https://scripts.sandboxappmax.com.br/v1/payments/tokenize",
    );
  });

  it("HTTP não-2xx → CardTokenizationError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ errors: { message: "bad" } }), {
          status: 422,
        }),
      ),
    );
    await expect(tokenizeCardAppmax(INPUT, CFG)).rejects.toBeInstanceOf(
      CardTokenizationError,
    );
  });

  it("falha de rede/timeout → CardTokenizationError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new DOMException("timeout", "TimeoutError")),
    );
    await expect(tokenizeCardAppmax(INPUT, CFG)).rejects.toBeInstanceOf(
      CardTokenizationError,
    );
  });

  it("resposta sem token (ou não-JSON) → CardTokenizationError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: {} }), { status: 200 })),
    );
    await expect(tokenizeCardAppmax(INPUT, CFG)).rejects.toBeInstanceOf(
      CardTokenizationError,
    );

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("<html>proxy error</html>", { status: 200 })),
    );
    await expect(tokenizeCardAppmax(INPUT, CFG)).rejects.toBeInstanceOf(
      CardTokenizationError,
    );
  });

  it("REGRA DURA: mensagem de erro nunca contém dígitos do cartão", async () => {
    // Resposta maliciosa/verbosa que ECOA os dados enviados — nada dela pode
    // vazar para a mensagem do erro.
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ errors: { number: ["4000000000000010 inválido"] } }),
          { status: 422 },
        ),
      ),
    );
    try {
      await tokenizeCardAppmax(INPUT, CFG);
      expect.unreachable("deveria ter lançado");
    } catch (err) {
      const msg = (err as Error).message;
      expect(msg).not.toMatch(/\d{4}/); // nenhum grupo de 4 dígitos (PAN/CVV)
      expect(msg).not.toContain(INPUT.cvv);
      expect((err as CardTokenizationError).code).toBe(
        "card_tokenization_failed",
      );
    }
  });
});

describe("tokenizeCardMock", () => {
  it("preserva a convenção do MockPaymentProvider (final 0002 recusa)", () => {
    expect(tokenizeCardMock("4242 4242 4242 4242")).toBe("tok_approved");
    expect(tokenizeCardMock("4000 0000 0000 0002")).toBe("tok_declined");
  });
});
