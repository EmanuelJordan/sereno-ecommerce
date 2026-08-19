import type { NextResponse } from "next/server";
import type { z } from "zod";
import { fail } from "@/lib/api-response";
import { payloadTooLarge } from "./responses";

/**
 * Lê e valida o corpo JSON de um request contra um schema zod. Devolve uma
 * união discriminada: o handler faz `if (!parsed.ok) return parsed.response`
 * e segue com `parsed.data` já tipado. Centraliza as respostas de erro de
 * corpo inválido (400) e de validação (422).
 */
export type ParsedBody<T> =
  | { ok: true; data: T }
  | { ok: false; response: NextResponse };

// Teto de corpo para payloads de API JSON (auth, etc.). Rejeitamos ANTES de
// bufferizar/parsear para não gastar memória/CPU com corpos gigantes de um
// atacante não autenticado (o parse acontece antes do rate limit). Corpos sem
// Content-Length (chunked) ficam por conta do `client_max_body_size` do proxy
// reverso na Fase 8.
const MAX_BODY_BYTES = 16 * 1024;

export async function parseBody<S extends z.ZodType>(
  req: Request,
  schema: S,
): Promise<ParsedBody<z.infer<S>>> {
  const contentLength = Number(req.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return { ok: false, response: payloadTooLarge() };
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return {
      ok: false,
      response: fail("invalid_body", "Corpo inválido: JSON esperado.", 400),
    };
  }

  const result = schema.safeParse(raw);
  if (!result.success) {
    const first = result.error.issues[0];
    return {
      ok: false,
      response: fail("validation_error", first?.message ?? "Dados inválidos.", 422),
    };
  }

  return { ok: true, data: result.data };
}
