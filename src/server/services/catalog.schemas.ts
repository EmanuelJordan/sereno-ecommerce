import { z } from "zod";

/**
 * Parâmetros de busca do catálogo. Termos vazios/só-espaço viram `undefined`
 * (sem filtro); acima de 80 chars é rejeitado (422). A busca em si é feita com
 * `contains` parametrizado do Prisma — sem SQL cru, sem injeção.
 */
const optionalTerm = z
  .string()
  .max(80, "Parâmetro longo demais.")
  .optional()
  .transform((v) => {
    const trimmed = v?.trim();
    return trimmed ? trimmed : undefined;
  });

export const productQuerySchema = z.object({
  category: optionalTerm,
  q: optionalTerm,
});
