import type { User } from "@/generated/prisma/client";

/**
 * DTO seguro do usuário: só campos que podem ir ao cliente. NUNCA inclui
 * `passwordHash`, `cpfEncrypted`, `phone` ou outros dados sensíveis — retornar
 * a entidade Prisma crua vazaria isso.
 */
export interface UserDTO {
  id: string;
  email: string;
  fullName: string | null;
  role: User["role"];
  emailVerified: boolean;
  marketingOptIn: boolean;
  createdAt: string;
}

export function toUserDTO(user: User): UserDTO {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    emailVerified: user.emailVerifiedAt !== null,
    marketingOptIn: user.marketingOptIn,
    createdAt: user.createdAt.toISOString(),
  };
}
