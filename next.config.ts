import type { NextConfig } from "next";
// Import relativo (não `@/`): o next.config é carregado antes do alias de paths
// estar disponível. O módulo de headers é puro (sem imports), então resolve bem.
import { SECURITY_HEADERS } from "./src/server/security/headers";

/**
 * Cabeçalhos estáticos de segurança aplicados a TODAS as respostas (inclusive
 * API e assets). A CSP, que precisa de um nonce por request, é montada no
 * `src/proxy.ts` só para as rotas de HTML. Ver `src/server/security/headers.ts`.
 */
const nextConfig: NextConfig = {
  // Saída standalone alimenta o Dockerfile de produção (imagem enxuta).
  output: "standalone",
  // Deixa o driver adapter do Prisma e o pino como require nativo (não empacotar).
  // `pg`, `@prisma/client` e `@node-rs/argon2` já são externalizados de fábrica.
  // O pino usa require dinâmico (worker/transports) que o bundler não deve tocar.
  serverExternalPackages: ["@prisma/adapter-pg", "pino"],
  async headers() {
    return [{ source: "/:path*", headers: [...SECURITY_HEADERS] }];
  },
};

export default nextConfig;
