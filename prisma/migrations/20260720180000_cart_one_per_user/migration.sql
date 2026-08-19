-- Fase 4: no máximo um carrinho por usuário logado.
-- Substitui o índice comum em Cart.userId por um índice ÚNICO. No Postgres,
-- múltiplos NULLs são distintos num índice único, então carrinhos de convidado
-- (userId nulo) seguem convivendo; apenas usuários logados ficam limitados a um.

-- DropIndex
DROP INDEX "Cart_userId_idx";

-- CreateIndex
CREATE UNIQUE INDEX "Cart_userId_key" ON "Cart"("userId");
