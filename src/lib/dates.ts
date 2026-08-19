/**
 * Datas são SEMPRE armazenadas em UTC no banco.
 * A conversão para o horário de Brasília acontece apenas na exibição,
 * usando o timezone da IANA — nunca dependemos do TZ do servidor.
 */
const SAO_PAULO_TZ = "America/Sao_Paulo";

/** Formata uma data no fuso de São Paulo. Ex.: "18/07/2026 14:30". */
export function formatDateTimeBR(date: Date): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: SAO_PAULO_TZ,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/** Formata apenas a data (sem hora) no fuso de São Paulo. Ex.: "18/07/2026". */
export function formatDateBR(date: Date): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: SAO_PAULO_TZ,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

/**
 * Ano corrente no fuso de São Paulo. Usado no número do pedido (SRN-YYYY-…) para
 * que a virada do ano siga o horário de Brasília, não o TZ do servidor (que em
 * UTC viraria o ano cedo demais numa compra da noite de 31/12).
 */
export function saoPauloYear(date: Date = new Date()): number {
  return Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: SAO_PAULO_TZ,
      year: "numeric",
    }).format(date),
  );
}

/**
 * Hora (0–23) corrente no fuso de São Paulo. Usada pelo hero para renderizar
 * a cena do período certo já no servidor (a homepage é force-dynamic).
 * hourCycle "h23" garante meia-noite = 0 (nunca "24").
 */
export function saoPauloHour(date: Date = new Date()): number {
  return Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: SAO_PAULO_TZ,
      hour: "numeric",
      hourCycle: "h23",
    }).format(date),
  );
}

/** Partes ano/mês/dia da data no fuso de São Paulo (mês 1–12). */
function saoPauloParts(date: Date): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SAO_PAULO_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

/**
 * Soma `businessDays` dias ÚTEIS a partir de `from`, contando pelo calendário de
 * São Paulo (sábado/domingo não contam; feriados nacionais NÃO são considerados
 * nesta versão). Retorna o instante do FIM do dia útil-alvo (23:59:59,999 no
 * horário de Brasília) como um `Date` em UTC — usado como prazo de postagem.
 *
 * O fuso é fixo em −03:00 (o Brasil não tem horário de verão desde 2019), então a
 * conversão do fim-de-dia local para UTC é o offset explícito no ISO.
 */
export function addBusinessDays(from: Date, businessDays: number): Date {
  const { year, month, day } = saoPauloParts(from);
  // Cursor no "meio-dia UTC" da data local — longe de qualquer borda de fuso, e
  // getUTCDay() reflete o dia da semana da data de calendário.
  const cursor = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  let added = 0;
  while (added < businessDays) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const dow = cursor.getUTCDay(); // 0 = domingo, 6 = sábado
    if (dow !== 0 && dow !== 6) added++;
  }
  const y = cursor.getUTCFullYear();
  const m = String(cursor.getUTCMonth() + 1).padStart(2, "0");
  const d = String(cursor.getUTCDate()).padStart(2, "0");
  return new Date(`${y}-${m}-${d}T23:59:59.999-03:00`);
}
