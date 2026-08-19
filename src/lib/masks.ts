/**
 * Máscaras de digitação para os formulários de compra (client-side, puras).
 * Só formatam a exibição — a validação e a normalização para envio ficam em
 * src/lib/validation/br.ts (cpfSchema/cepSchema), sempre revalidadas no servidor.
 */

/** "01310100" → "01310-100" (limita a 8 dígitos). */
export function maskCEP(input: string): string {
  const d = input.replace(/\D/g, "").slice(0, 8);
  if (d.length <= 5) return d;
  return `${d.slice(0, 5)}-${d.slice(5)}`;
}

/** "52998224725" → "529.982.247-25" (limita a 11 dígitos). */
export function maskCPF(input: string): string {
  const d = input.replace(/\D/g, "").slice(0, 11);
  const parts = [d.slice(0, 3), d.slice(3, 6), d.slice(6, 9)].filter(Boolean);
  const tail = d.slice(9);
  return parts.join(".") + (tail ? `-${tail}` : "");
}

/** "11987654321" → "(11) 98765-4321"; fixo de 10 dígitos → "(11) 3456-7890". */
export function maskPhone(input: string): string {
  const d = input.replace(/\D/g, "").slice(0, 11);
  if (d.length === 0) return "";
  if (d.length <= 2) return `(${d}`;
  const prefixLen = d.length === 11 ? 7 : 6;
  const middle = d.slice(2, prefixLen);
  const tail = d.slice(prefixLen);
  return `(${d.slice(0, 2)}) ${middle}${tail ? `-${tail}` : ""}`;
}
