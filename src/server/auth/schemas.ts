import { z } from "zod";

/**
 * Schemas de entrada da autenticação. `.strict()` rejeita campos extras (evita
 * mass-assignment). E-mail é normalizado (trim + minúsculas) já aqui, então o
 * resto do código sempre recebe a forma canônica.
 */
const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "E-mail inválido.")
  .max(254, "E-mail inválido.")
  .email("E-mail inválido.");

// Política mínima: comprimento. Teto de 128 evita DoS de CPU no Argon2 com
// entradas gigantes. Seguimos a orientação NIST (comprimento > composição).
const passwordField = z
  .string()
  .min(8, "A senha deve ter ao menos 8 caracteres.")
  .max(128, "A senha deve ter no máximo 128 caracteres.");

export const registerSchema = z
  .object({
    email: emailField,
    password: passwordField,
    fullName: z.string().trim().min(1).max(120).optional(),
    // Consentimento LGPD obrigatório: precisa ser exatamente `true`.
    acceptTerms: z.literal(true, {
      error: "É necessário aceitar os termos de uso.",
    }),
    marketingOptIn: z.boolean().optional().default(false),
  })
  .strict();

export const loginSchema = z
  .object({
    email: emailField,
    // No login não aplicamos política de senha (só presença) — a senha correta
    // pode ser anterior a uma mudança de política.
    password: z.string().min(1, "Informe a senha.").max(128),
  })
  .strict();

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
