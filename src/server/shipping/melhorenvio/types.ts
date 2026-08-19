/**
 * Subconjunto TOLERANTE da resposta de `POST /api/v2/me/shipment/calculate` do
 * Melhor Envio. A API devolve um array (uma entrada por serviço: Correios PAC,
 * SEDEX, Jadlog, Loggi…). Serviços que não atendem a rota vêm com `error`
 * preenchido e sem `price` — nós os descartamos na curadoria.
 *
 * Tudo opcional de propósito: o corpo do gateway é entrada externa não confiável;
 * o provider valida cada campo antes de usar (preço parseável, prazo presente).
 */
export interface MelhorEnvioService {
  id?: number;
  /** Nome do serviço (ex.: "PAC", "SEDEX", ".Package"). */
  name?: string;
  /** Preço em reais como string ("24.50") ou número. Ausente quando há `error`. */
  price?: string | number | null;
  /** Prazo em dias úteis. */
  delivery_time?: number | null;
  /** Faixa de prazo, quando informada. */
  delivery_range?: { min?: number | null; max?: number | null } | null;
  /** Transportadora (ex.: { name: "Correios" }). */
  company?: { id?: number; name?: string } | null;
  /** Mensagem de indisponibilidade — presente ⇒ serviço não cotável nesta rota. */
  error?: string | null;
}
