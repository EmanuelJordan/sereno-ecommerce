/**
 * Leitura do corpo cru com teto de bytes, SEM confiar no `Content-Length` (opcional
 * e forjável — um POST chunked sem esse header burlaria uma checagem baseada nele).
 * Acumula do stream e aborta ao passar do limite, evitando bufferizar um corpo
 * gigante numa rota não autenticada (o webhook de pagamento). Devolve `null` se
 * exceder o teto — o chamador responde 413.
 */
export async function readCappedRawBody(
  req: Request,
  maxBytes: number,
): Promise<string | null> {
  const body = req.body;
  if (!body) return req.text(); // sem stream (ex.: sem corpo) — texto vazio/curto

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
