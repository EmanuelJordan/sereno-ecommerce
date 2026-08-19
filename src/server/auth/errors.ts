/**
 * Erro de domínio da autenticação. Carrega um `code` estável (para o envelope
 * da API) e o `status` HTTP apropriado. Mensagens são deliberadamente genéricas
 * onde vazariam informação (ver AUTH_ERRORS).
 */
export class AuthError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "AuthError";
    this.code = code;
    this.status = status;
  }
}

/**
 * Mensagem única e genérica para falha de login — idêntica se o e-mail não
 * existe OU se a senha está errada. Não revela qual dos dois, impedindo
 * enumeração de contas.
 */
export const INVALID_CREDENTIALS = new AuthError(
  "invalid_credentials",
  "E-mail ou senha inválidos.",
  401,
);

export const EMAIL_TAKEN = new AuthError(
  "email_taken",
  "Não foi possível concluir o cadastro com estes dados.",
  409,
);
