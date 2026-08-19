import { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { ServiceError } from "@/server/services/errors";
import { validateCoupon } from "@/server/services/coupon.service";
import { CART_EMPTY } from "@/server/services/order.errors";
import { MAX_ITEM_QUANTITY } from "./constants";
import {
  CART_ITEM_NOT_FOUND,
  CART_NOT_FOUND,
  INSUFFICIENT_STOCK,
  QUANTITY_LIMIT,
  VARIANT_NOT_FOUND,
} from "./errors";
import type { AddItemInput } from "./schemas";
import type {
  CartCouponView,
  CartMutationResult,
  CartOwner,
  CartView,
} from "./types";

/**
 * Serviço de carrinho (DB-backed para convidado E logado).
 *
 * Identidade: o carrinho do usuário logado é achado por `userId` (há no máximo um
 * — índice único `@@unique([userId])`); o de convidado pelo cookie assinado (id
 * resolvido antes, em cart/identity.ts). Preço e estoque são SEMPRE relidos do
 * banco — o cliente guarda só (variante, quantidade).
 *
 * Estoque no carrinho é uma checagem POR TENTATIVA (não reserva): a quantidade
 * não pode passar do saldo atual no momento do add/update. A baixa real, atômica,
 * só acontece no pagamento (Fase 5). Por isso um item pode ficar indisponível
 * depois se o saldo cair ou a variante sair do catálogo — a view sinaliza via
 * `inStock`, e o checkout revalida.
 */

// Aceita tanto o client normal quanto um client de transação (structural: o
// PrismaClient tem todos os membros do TransactionClient).
type DbClient = Prisma.TransactionClient;

const EMPTY_VIEW: CartView = {
  items: [],
  subtotalCents: 0,
  coupon: null,
  discountCents: 0,
  totalCents: 0,
  itemCount: 0,
};

/** userId do dono (para as regras de cupom por usuário), ou null p/ convidado. */
function ownerUserId(owner: CartOwner): string | null {
  return owner.kind === "user" ? owner.userId : null;
}

/**
 * Carrega a variante SE ela for comprável: ativa, de produto ativo, em categoria
 * ativa (mesma invariante do catálogo). Devolve só id + saldo; a view completa é
 * montada à parte. `null` ⇒ inexistente ou fora do catálogo.
 */
async function loadPurchasableVariant(client: DbClient, variantId: string) {
  return client.productVariant.findFirst({
    where: {
      id: variantId,
      active: true,
      product: { active: true, category: { active: true } },
    },
    select: { id: true, stockQuantity: true },
  });
}

/** Acha o id do carrinho do dono, SEM criar. `null` se ainda não existe. */
export async function findCartId(
  client: DbClient,
  owner: CartOwner,
): Promise<string | null> {
  if (owner.kind === "user") {
    // `@@unique([userId])` garante no máximo um carrinho por usuário.
    const cart = await client.cart.findUnique({
      where: { userId: owner.userId },
      select: { id: true },
    });
    return cart?.id ?? null;
  }

  if (!owner.guestCartId) return null;
  const cart = await client.cart.findFirst({
    where: { id: owner.guestCartId, userId: null }, // só carrinhos de convidado
    select: { id: true },
  });
  return cart?.id ?? null;
}

/**
 * Garante o carrinho do usuário FORA de qualquer transação de item, tolerando a
 * corrida em que duas requisições criam o primeiro carrinho ao mesmo tempo: o
 * índice único rejeita o 2º INSERT (P2002) e refazemos o find. (Tratar P2002
 * DENTRO de uma transação não funcionaria — no Postgres o erro aborta a tx toda.)
 */
async function ensureUserCartId(userId: string): Promise<string> {
  const existing = await db.cart.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (existing) return existing.id;

  try {
    const cart = await db.cart.create({ data: { userId }, select: { id: true } });
    return cart.id;
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      const again = await db.cart.findUnique({
        where: { userId },
        select: { id: true },
      });
      if (again) return again.id;
    }
    throw err;
  }
}

/**
 * Resolve o carrinho de convidado DENTRO da transação de item: reusa o do cookie
 * se válido, senão cria um novo. Criar aqui (e não fora) faz um add rejeitado
 * (ex.: sem estoque) sofrer rollback e não deixar carrinho de convidado órfão.
 */
async function ensureGuestCartIdTx(
  tx: DbClient,
  guestCartId: string | null,
): Promise<string> {
  if (guestCartId) {
    const existing = await tx.cart.findFirst({
      where: { id: guestCartId, userId: null },
      select: { id: true },
    });
    if (existing) return existing.id;
  }
  const cart = await tx.cart.create({ data: {}, select: { id: true } });
  return cart.id;
}

/**
 * Revalida o cupom aplicado ao carrinho contra o subtotal/usuário atuais. O cupom
 * pode ter expirado, estourado o limite ou o subtotal ter caído abaixo do mínimo —
 * nesse caso a leitura simplesmente NÃO aplica o desconto (coupon `null`), sem
 * mutar o banco (o `couponId` fica; o checkout revalida e recusa se for o caso).
 */
async function resolveCartCoupon(
  client: DbClient,
  couponCode: string | null,
  subtotalCents: number,
  userId: string | null,
): Promise<CartCouponView | null> {
  if (!couponCode) return null;
  try {
    const v = await validateCoupon({
      code: couponCode,
      subtotalCents,
      userId,
      client,
    });
    return { code: v.code, discountCents: v.discountCents };
  } catch (err) {
    if (err instanceof ServiceError) return null; // cupom deixou de valer
    throw err;
  }
}

/** Monta a view do carrinho relendo preço/disponibilidade (e o cupom) do banco. */
async function buildCartView(
  client: DbClient,
  cartId: string | null,
  userId: string | null,
): Promise<CartView> {
  if (!cartId) return EMPTY_VIEW;

  const cart = await client.cart.findUnique({
    where: { id: cartId },
    select: { coupon: { select: { code: true } } },
  });

  const items = await client.cartItem.findMany({
    where: { cartId },
    orderBy: { createdAt: "asc" },
    include: {
      variant: {
        select: {
          id: true,
          sku: true,
          name: true,
          priceCents: true,
          compareAtPriceCents: true,
          stockQuantity: true,
          active: true,
          product: {
            select: {
              slug: true,
              name: true,
              images: true,
              active: true,
              category: { select: { active: true } },
            },
          },
        },
      },
    },
  });

  const itemViews = items.map((it) => {
    const v = it.variant;
    // `inStock` = a LINHA é atendível agora: variante ativa, em produto+categoria
    // ativos, e saldo >= a quantidade pedida. Um item que saiu do catálogo ou cujo
    // saldo caiu abaixo da quantidade aparece indisponível — coerente com o PATCH
    // (que o rejeita) e com o checkout (que revalida). Não vaza o saldo exato.
    const fulfillable =
      v.active &&
      v.product.active &&
      v.product.category.active &&
      v.stockQuantity >= it.quantity;
    return {
      variantId: v.id,
      productSlug: v.product.slug,
      productName: v.product.name,
      variantName: v.name,
      sku: v.sku,
      image: v.product.images[0] ?? null,
      unitPriceCents: v.priceCents,
      compareAtPriceCents: v.compareAtPriceCents,
      quantity: it.quantity,
      lineTotalCents: v.priceCents * it.quantity,
      inStock: fulfillable,
    };
  });

  const subtotalCents = itemViews.reduce((sum, i) => sum + i.lineTotalCents, 0);
  const coupon = await resolveCartCoupon(
    client,
    cart?.coupon?.code ?? null,
    subtotalCents,
    userId,
  );
  const discountCents = coupon?.discountCents ?? 0;

  return {
    items: itemViews,
    subtotalCents,
    coupon,
    discountCents,
    totalCents: subtotalCents - discountCents,
    itemCount: itemViews.reduce((sum, i) => sum + i.quantity, 0),
  };
}

/** Lê o carrinho do dono (nunca cria; convidado sem carrinho ⇒ view vazia). */
export async function getCart(owner: CartOwner): Promise<CartView> {
  const cartId = await findCartId(db, owner);
  return buildCartView(db, cartId, ownerUserId(owner));
}

/**
 * Adiciona `quantity` de uma variante (mescla com a linha existente). A soma
 * resultante precisa caber no estoque e no teto por item.
 *
 * O carrinho do usuário é garantido ANTES da transação (um por conta; persiste
 * mesmo se o add falhar). O de convidado é criado DENTRO da transação, então um
 * erro (variante/estoque/teto) faz rollback e não deixa carrinho órfão.
 */
export async function addItem(
  owner: CartOwner,
  input: AddItemInput,
): Promise<CartMutationResult> {
  const userCartId =
    owner.kind === "user" ? await ensureUserCartId(owner.userId) : null;

  const cartId = await db.$transaction(async (tx) => {
    const variant = await loadPurchasableVariant(tx, input.variantId);
    if (!variant) throw VARIANT_NOT_FOUND;

    const id =
      userCartId ??
      (await ensureGuestCartIdTx(
        tx,
        owner.kind === "guest" ? owner.guestCartId : null,
      ));

    const existing = await tx.cartItem.findUnique({
      where: { cartId_variantId: { cartId: id, variantId: variant.id } },
      select: { quantity: true },
    });

    const newQty = (existing?.quantity ?? 0) + input.quantity;
    if (newQty > variant.stockQuantity) throw INSUFFICIENT_STOCK;
    if (newQty > MAX_ITEM_QUANTITY) throw QUANTITY_LIMIT;

    await tx.cartItem.upsert({
      where: { cartId_variantId: { cartId: id, variantId: variant.id } },
      create: { cartId: id, variantId: variant.id, quantity: newQty },
      update: { quantity: newQty },
    });
    return id;
  });

  const view = await buildCartView(db, cartId, ownerUserId(owner));
  return { view, cartId };
}

/**
 * Define a quantidade ABSOLUTA de um item já no carrinho (>= 1). Remoção é via
 * `removeItem` (DELETE). 404 `cart_not_found` se o dono não tem carrinho;
 * `item_not_found` se o carrinho existe mas não tem o item.
 */
export async function updateItem(
  owner: CartOwner,
  variantId: string,
  quantity: number,
): Promise<CartMutationResult> {
  const cartId = await db.$transaction(async (tx) => {
    const id = await findCartId(tx, owner);
    if (!id) throw CART_NOT_FOUND;

    const existing = await tx.cartItem.findUnique({
      where: { cartId_variantId: { cartId: id, variantId } },
      select: { id: true },
    });
    if (!existing) throw CART_ITEM_NOT_FOUND;

    const variant = await loadPurchasableVariant(tx, variantId);
    if (!variant) throw VARIANT_NOT_FOUND; // variante saiu do catálogo
    if (quantity > variant.stockQuantity) throw INSUFFICIENT_STOCK;
    if (quantity > MAX_ITEM_QUANTITY) throw QUANTITY_LIMIT;

    await tx.cartItem.update({
      where: { cartId_variantId: { cartId: id, variantId } },
      data: { quantity },
    });
    return id;
  });

  const view = await buildCartView(db, cartId, ownerUserId(owner));
  return { view, cartId };
}

/**
 * Remove um item do carrinho. Idempotente quanto ao item (remover algo já ausente
 * ainda responde a view atual); 404 só quando o carrinho em si não existe.
 */
export async function removeItem(
  owner: CartOwner,
  variantId: string,
): Promise<CartMutationResult> {
  const cartId = await findCartId(db, owner);
  if (!cartId) throw CART_NOT_FOUND;

  await db.cartItem.deleteMany({ where: { cartId, variantId } });
  const view = await buildCartView(db, cartId, ownerUserId(owner));
  return { view, cartId };
}

/**
 * Funde o carrinho de convidado (do cookie) no carrinho da conta, no login.
 * Para cada item de convidado, soma com a linha existente do usuário SEM nunca
 * reduzir o que a conta já tinha: o teto de estoque limita só o acréscimo do
 * convidado (linhas acima do estoque são mantidas e revalidadas no checkout). O
 * carrinho de convidado é consumido ao final. Tolerante: cookie inválido ⇒ no-op.
 */
export async function mergeGuestCartIntoUser(
  userId: string,
  guestCartId: string,
): Promise<void> {
  const guestCart = await db.cart.findFirst({
    where: { id: guestCartId, userId: null },
    include: { items: true },
  });
  if (!guestCart) return; // cookie sem carrinho de convidado correspondente

  // Vazio: nada a fundir — só consome (sem criar carrinho de conta à toa).
  if (guestCart.items.length === 0) {
    await db.cart.deleteMany({ where: { id: guestCart.id } });
    return;
  }

  const userCartId = await ensureUserCartId(userId);

  await db.$transaction(async (tx) => {
    for (const gi of guestCart.items) {
      const variant = await loadPurchasableVariant(tx, gi.variantId);
      if (!variant) continue; // variante fora do catálogo → pula

      const existing = await tx.cartItem.findUnique({
        where: { cartId_variantId: { cartId: userCartId, variantId: gi.variantId } },
        select: { quantity: true },
      });
      const existingQty = existing?.quantity ?? 0;
      const desired = existingQty + gi.quantity;
      // Nunca abaixo do que a conta já tinha; o estoque só limita o acréscimo.
      const capped = Math.min(
        desired,
        MAX_ITEM_QUANTITY,
        Math.max(variant.stockQuantity, existingQty),
      );
      if (capped < 1) continue; // linha NOVA de item sem estoque → não carrega

      await tx.cartItem.upsert({
        where: { cartId_variantId: { cartId: userCartId, variantId: gi.variantId } },
        create: { cartId: userCartId, variantId: gi.variantId, quantity: capped },
        update: { quantity: capped },
      });
    }

    // Consome o carrinho de convidado na mesma transação (cascata apaga itens).
    await tx.cart.deleteMany({ where: { id: guestCart.id } });
  });
}

/**
 * Aplica um cupom ao carrinho. Valida o cupom contra o subtotal + usuário atuais
 * (regras completas em coupon.service) ANTES de gravar — um cupom inválido nunca é
 * anexado. Exige um carrinho não-vazio (aplicar cupom a carrinho vazio → 422). O
 * desconto é recalculado a cada leitura, então guardamos só a referência (couponId).
 */
export async function applyCoupon(
  owner: CartOwner,
  code: string,
): Promise<CartMutationResult> {
  const userId = ownerUserId(owner);
  const cartId =
    owner.kind === "user"
      ? await ensureUserCartId(owner.userId)
      : await findCartId(db, owner);
  if (!cartId) throw CART_EMPTY;

  const view = await buildCartView(db, cartId, userId);
  if (view.items.length === 0) throw CART_EMPTY;

  // Valida (lança ServiceError se inválido) — usa o subtotal do banco, nunca do cliente.
  const coupon = await validateCoupon({
    code,
    subtotalCents: view.subtotalCents,
    userId,
  });

  await db.cart.update({
    where: { id: cartId },
    data: { couponId: coupon.couponId },
  });

  return { view: await buildCartView(db, cartId, userId), cartId };
}

/**
 * Remove o cupom do carrinho (idempotente). 404 só se o dono não tem carrinho.
 */
export async function removeCoupon(
  owner: CartOwner,
): Promise<CartMutationResult> {
  const cartId = await findCartId(db, owner);
  if (!cartId) throw CART_NOT_FOUND;

  await db.cart.update({ where: { id: cartId }, data: { couponId: null } });
  return { view: await buildCartView(db, cartId, ownerUserId(owner)), cartId };
}
