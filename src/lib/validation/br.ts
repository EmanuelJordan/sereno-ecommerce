import { z } from "zod";

/**
 * Validações específicas do Brasil: CPF (com dígitos verificadores) e CEP.
 * Mantidas puras e sem dependência de framework para serem facilmente
 * testáveis em unidade.
 */

/** Valida os dígitos verificadores de um CPF. Aceita com ou sem máscara. */
export function isValidCPF(input: string): boolean {
  const cpf = input.replace(/\D/g, "");
  if (cpf.length !== 11) return false;
  // Rejeita sequências repetidas (000..., 111..., etc.), que passam no cálculo.
  if (/^(\d)\1{10}$/.test(cpf)) return false;

  const digits = cpf.split("").map(Number);

  const calcCheck = (length: number): number => {
    let sum = 0;
    for (let i = 0; i < length; i++) {
      sum += digits[i]! * (length + 1 - i);
    }
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };

  return calcCheck(9) === digits[9] && calcCheck(10) === digits[10];
}

/** Normaliza um CPF para apenas dígitos. */
export function normalizeCPF(input: string): string {
  return input.replace(/\D/g, "");
}

/** Normaliza um CEP para apenas dígitos (8 caracteres). */
export function normalizeCEP(input: string): string {
  return input.replace(/\D/g, "");
}

/** Schema zod de CPF: valida os dígitos e devolve só os números. */
export const cpfSchema = z
  .string()
  .refine(isValidCPF, { message: "CPF inválido" })
  .transform(normalizeCPF);

/** Schema zod de CEP: 8 dígitos, aceita "12345-678" ou "12345678". */
export const cepSchema = z
  .string()
  .refine((v) => /^\d{5}-?\d{3}$/.test(v.trim()), { message: "CEP inválido" })
  .transform(normalizeCEP);

/** UF brasileira (2 letras maiúsculas). */
export const ufSchema = z
  .string()
  .trim()
  .toUpperCase()
  .refine((v) => UFS.has(v), { message: "UF inválida" });

const UFS = new Set([
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS",
  "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC",
  "SP", "SE", "TO",
]);
