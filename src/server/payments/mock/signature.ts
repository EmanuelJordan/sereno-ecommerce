import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/env";

/**
 * Assinatura HMAC-SHA256 dos webhooks do provedor MOCK, sobre o corpo CRU.
 *
 * `signMockPayload` é usada pela rota de dev `/api/dev/payments/simulate` (e pelos
 * testes) para produzir uma assinatura VÁLIDA de verdade — o simulate passa pelo
 * mesmo caminho verificado de um webhook real, então o teste de forja (assinatura
 * ausente/errada/corpo adulterado) falha exatamente como falharia contra um gateway
 * de verdade. A verificação é em tempo constante.
 */
export function signMockPayload(rawBody: string): string {
  return createHmac("sha256", env.MOCK_WEBHOOK_SECRET)
    .update(rawBody)
    .digest("base64url");
}

export function verifyMockSignature(
  rawBody: string,
  signature: string | null,
): boolean {
  if (!signature) return false;
  const expected = signMockPayload(rawBody);
  const provided = Buffer.from(signature);
  const expectedBuf = Buffer.from(expected);
  // Comprimentos diferentes: timingSafeEqual lançaria — rejeita antes.
  if (provided.length !== expectedBuf.length) return false;
  return timingSafeEqual(provided, expectedBuf);
}
