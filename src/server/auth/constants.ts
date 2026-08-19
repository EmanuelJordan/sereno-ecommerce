/**
 * Constantes de auth sem dependências — isolado aqui para o `proxy.ts` importar
 * o nome do cookie sem puxar `@/env` (e sua validação de boot) para o bundle do
 * proxy. Por isso lemos `process.env.NODE_ENV` direto (exceção pontual à regra
 * de usar só `@/env`): manter zero import mantém o proxy enxuto.
 *
 * Em produção usamos o prefixo `__Host-`: o browser só aceita o cookie se ele
 * for Secure, Path=/ e SEM atributo Domain — o que impede qualquer subdomínio de
 * gravar/sombrear o cookie de sessão do domínio apex (anti session-fixation por
 * injeção de cookie de subdomínio). Em dev (HTTP) o prefixo é omitido porque
 * `__Host-` exige Secure, que não vale sob HTTP.
 */
export const SESSION_COOKIE =
  process.env.NODE_ENV === "production"
    ? "__Host-sereno_session"
    : "sereno_session";
