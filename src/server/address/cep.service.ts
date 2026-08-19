import { logger } from "@/server/observability/logger";

/**
 * Consulta de CEP para autopreenchimento do endereço no checkout. É um PROXY
 * server-side do ViaCEP: mantém a CSP fechada (o browser fala só com `/api`),
 * permite timeout/log e rate limit na rota.
 *
 * É CONVENIÊNCIA, não fonte de verdade: o cliente confere e pode editar tudo, e
 * o servidor nunca confia nesses dados — o endereço do pedido vem do formulário
 * no checkout, validado como sempre. Best-effort: qualquer falha ⇒ `null` e o
 * cliente digita à mão.
 */
export interface CepAddress {
  /** 8 dígitos. */
  cep: string;
  /** Logradouro — vazio em CEP de cidade inteira (o cliente completa). */
  street: string;
  /** Bairro — idem. */
  district: string;
  city: string;
  /** UF (2 letras, maiúsculas). */
  uf: string;
}

const VIACEP_TIMEOUT_MS = 4_000;

export async function lookupCep(cep: string): Promise<CepAddress | null> {
  const digits = cep.replace(/\D/g, "");
  if (!/^\d{8}$/.test(digits)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), VIACEP_TIMEOUT_MS);
  try {
    const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      erro?: boolean | string;
      logradouro?: string;
      bairro?: string;
      localidade?: string;
      uf?: string;
    };
    // ViaCEP responde `{ "erro": true }` para CEP inexistente.
    if (data.erro || !data.localidade || !data.uf) return null;
    return {
      cep: digits,
      street: (data.logradouro ?? "").trim(),
      district: (data.bairro ?? "").trim(),
      city: data.localidade.trim(),
      uf: data.uf.trim().toUpperCase(),
    };
  } catch (err) {
    // Timeout/rede/JSON inválido — autopreenchimento é best-effort.
    logger.warn({ err }, "cep: consulta ao ViaCEP falhou");
    return null;
  } finally {
    clearTimeout(timer);
  }
}
