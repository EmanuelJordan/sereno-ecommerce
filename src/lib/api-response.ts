import { NextResponse } from "next/server";

/**
 * Envelope único de resposta da API.
 * Sucesso: { ok: true, data }
 * Erro:    { ok: false, error: { code, message } }
 *
 * Padronizar isto desde o início evita que cada rota invente seu próprio
 * formato — o frontend (futuro) e os testes tratam tudo de um jeito só.
 */
export type ApiSuccess<T> = { ok: true; data: T };
export type ApiError = { ok: false; error: { code: string; message: string } };
export type ApiResponse<T> = ApiSuccess<T> | ApiError;

export function ok<T>(data: T, init?: ResponseInit) {
  return NextResponse.json<ApiSuccess<T>>({ ok: true, data }, init);
}

export function fail(
  code: string,
  message: string,
  status = 400,
): NextResponse<ApiError> {
  return NextResponse.json<ApiError>(
    { ok: false, error: { code, message } },
    { status },
  );
}
