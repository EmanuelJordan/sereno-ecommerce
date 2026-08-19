/**
 * Scrub de PII do payload de webhook ANTES de persistir (LGPD — o webhook da
 * Appmax traz CPF/CNPJ, e-mail, telefone e endereço EM CLARO; a integração Appmax
 * §11.2). `PaymentEvent.payload` é durável, então grava-se só a versão limpa.
 *
 * Estratégia: DENYLIST recursiva. O shape real do `data` varia (a própria doc
 * se contradiz — flat × aninhado), então derrubamos subárvores e chaves
 * sabidamente de PII e mantemos o resto. Perder um campo não mapeado não custa
 * nada: o corpo do webhook é só GATILHO — a transição usa a reconsulta na API.
 */

const REDACTED = "[pii removida]";
const MAX_DEPTH = 8; // payloads reais são rasos; evita recursão patológica

/** Subárvores 100% PII — substituídas inteiras. */
const SCRUB_SUBTREES = new Set([
  "customer",
  "partner_merchant",
  "address",
  "billing_address",
  "shipping_address",
  "delivery_address",
]);

/** Chaves-folha de PII, onde quer que apareçam. */
const SCRUB_KEYS = new Set([
  "email",
  "phone",
  "telephone",
  "cellphone",
  "document_number",
  "document",
  "cpf",
  "cnpj",
  "first_name",
  "last_name",
  "full_name",
  "fullname",
  "holder_name",
  "ip",
  "postcode",
  "zip_code",
  "zipcode",
  "cep",
  "street",
  "complement",
  "district",
  "neighborhood",
  "city",
  "state",
  "uf",
  "address_number",
  "card_number",
  "merchant_email",
  "merchant_document_number",
  "merchant_phone",
]);

export function scrubWebhookPayload(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return REDACTED;
  if (Array.isArray(value)) {
    return value.map((item) => scrubWebhookPayload(item, depth + 1));
  }
  if (typeof value !== "object" || value === null) return value;

  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value)) {
    const lower = key.toLowerCase();
    if (SCRUB_SUBTREES.has(lower) || SCRUB_KEYS.has(lower)) {
      out[key] = REDACTED;
      continue;
    }
    out[key] = scrubWebhookPayload(val, depth + 1);
  }
  return out;
}
