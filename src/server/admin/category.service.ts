import { db } from "@/server/db";

/**
 * Leitura de categorias para o admin (o seletor do formulário de produto). O CRUD
 * completo de categorias não está no escopo da Fase 6 (o seed já cria as
 * categorias); aqui é só a listagem.
 */
export interface AdminCategoryOption {
  id: string;
  name: string;
  active: boolean;
}

export async function listCategories(): Promise<AdminCategoryOption[]> {
  const categories = await db.category.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, active: true },
  });
  return categories;
}
