import { ServiceError } from "@/server/services/errors";

/** Erros de domínio das operações de LGPD (anonimização/erasure). */
export const USER_NOT_FOUND = new ServiceError(
  "user_not_found",
  "Usuário não encontrado.",
  404,
);
