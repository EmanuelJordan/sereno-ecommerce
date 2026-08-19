import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";
import { POST as register } from "@/app/api/auth/register/route";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as addItemRoute } from "@/app/api/cart/items/route";
import { POST as checkoutRoute } from "@/app/api/checkout/route";
import { POST as sweepRoute } from "@/app/api/cron/sweep/route";
import { SESSION_COOKIE } from "@/server/auth/constants";
import { CART_COOKIE } from "@/server/cart/constants";
import { OrderStatus, PaymentStatus } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { clearSentEmails, sentEmails } from "@/server/email/memory.provider";
import { anonymizeUser } from "@/server/lgpd/anonymize.service";
import {
  sweepAbandonedGuestCarts,
  sweepExpiredPendingOrders,
} from "@/server/maintenance/sweep.service";
import { decrypt } from "@/server/security/crypto";
import { resetAllRateLimiters } from "@/server/security/rate-limit";

/**
 * Integração da Fase 8 (hardening): anonimização LGPD (preserva pedidos, apaga
 * PII), varredura de manutenção (pedidos pendentes vencidos + carrinhos de
 * convidado) e o CPF cifrado ponta-a-ponta (checkout → repouso → decifra).
 */

const ORIGIN = "http://localhost:3000";
const url = (path: string) => `${ORIGIN}${path}`;
const VALID_CPF = "11144477735"; // dígitos verificadores válidos

interface ReqOpts {
  method?: string;
  body?: unknown;
  cart?: string;
  session?: string;
  headers?: Record<string, string>;
  origin?: string | false;
}

function req(path: string, opts: ReqOpts = {}) {
  const headers: Record<string, string> = { ...opts.headers };
  const cookies: string[] = [];
  if (opts.cart) cookies.push(`${CART_COOKIE}=${opts.cart}`);
  if (opts.session) cookies.push(`${SESSION_COOKIE}=${opts.session}`);
  if (cookies.length) headers.cookie = cookies.join("; ");
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.origin !== false) {
    headers.origin = typeof opts.origin === "string" ? opts.origin : ORIGIN;
  }
  return new NextRequest(url(path), {
    method: opts.method ?? "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

async function seedVariant(sku = "V-A") {
  const category = await db.category.create({ data: { slug: `c-${sku}`, name: "Cat" } });
  const product = await db.product.create({
    data: {
      slug: `p-${sku}`,
      name: "Óculos Sereno",
      images: ["/x.jpg"],
      categoryId: category.id,
      variants: { create: [{ sku, name: "A", priceCents: 24900, stockQuantity: 10 }] },
    },
    include: { variants: true },
  });
  return product.variants[0]!;
}

async function registerCustomer(email: string): Promise<string> {
  const res = await register(
    req("/api/auth/register", {
      method: "POST",
      body: { email, password: "senha-super-123", acceptTerms: true },
    }),
  );
  expect(res.status).toBe(201);
  return res.cookies.get(SESSION_COOKIE)!.value;
}

const ADDRESS = {
  recipientName: "Alice Silva",
  cep: "01311-000",
  street: "Av. Paulista",
  number: "1000",
  district: "Bela Vista",
  city: "São Paulo",
  state: "SP",
  phone: "11999998888",
};

/** Cria um pedido PAGO de um usuário logado (cartão aprovado síncrono, com CPF). */
async function paidOrderForUser(email: string) {
  const session = await registerCustomer(email);
  const variant = await seedVariant(`SKU-${email}`);
  const add = await addItemRoute(
    req("/api/cart/items", {
      method: "POST",
      body: { variantId: variant.id, quantity: 1 },
      session,
    }),
  );
  expect(add.status).toBe(200);

  const res = await checkoutRoute(
    req("/api/checkout", {
      method: "POST",
      session,
      body: {
        email,
        customerName: "Alice Silva",
        cpf: VALID_CPF,
        shippingAddress: ADDRESS,
        shippingMethod: "pac",
        paymentMethod: "CREDIT_CARD",
        cardToken: "tok_approved",
        installments: 1,
      },
    }),
  );
  expect(res.status).toBe(201);
  const body = await res.json();
  const user = await db.user.findUniqueOrThrow({ where: { email } });
  return { session, userId: user.id, orderNumber: body.data.orderNumber as string };
}

beforeEach(() => {
  resetAllRateLimiters();
});

// ── CPF cifrado ponta-a-ponta ─────────────────────────────────────────────────
describe("CPF cifrado (e2e)", () => {
  it("o snapshot do pedido guarda o CPF cifrado, decifrável, nunca em claro", async () => {
    const { orderNumber } = await paidOrderForUser("cpf@example.com");
    const order = await db.order.findUniqueOrThrow({
      where: { orderNumber },
      select: { customerCpfEncrypted: true },
    });
    expect(order.customerCpfEncrypted).toBeTruthy();
    // Não é o texto claro (está cifrado no envelope versionado).
    expect(order.customerCpfEncrypted).not.toContain(VALID_CPF);
    expect(order.customerCpfEncrypted!.startsWith("1.")).toBe(true);
    // Decifra de volta ao CPF original.
    expect(decrypt(order.customerCpfEncrypted!)).toBe(VALID_CPF);
  });
});

// ── Anonimização LGPD ─────────────────────────────────────────────────────────
describe("anonymizeUser", () => {
  it("preserva o pedido (valores/itens) mas apaga a PII do titular e do snapshot", async () => {
    const { userId, orderNumber } = await paidOrderForUser("erase@example.com");
    // Preenche PII adicional no usuário para conferir que é zerada.
    await db.user.update({
      where: { id: userId },
      data: { fullName: "Alice Silva", phone: "11999998888", cpfLast4: "7735" },
    });

    const before = await db.order.findUniqueOrThrow({ where: { orderNumber } });
    const result = await anonymizeUser(userId);

    expect(result.ordersRetained).toBe(1);
    expect(result.alreadyAnonymized).toBe(false);

    // Pedido RETIDO com os valores intactos (base fiscal).
    const after = await db.order.findUniqueOrThrow({ where: { orderNumber } });
    expect(after.status).toBe(before.status);
    expect(after.totalCents).toBe(before.totalCents);
    expect(after.subtotalCents).toBe(before.subtotalCents);
    const items = await db.orderItem.count({ where: { orderId: after.id } });
    expect(items).toBe(1);

    // ...mas sem PII no snapshot.
    expect(after.email).toBe(`anonymized+${userId}@anonymized.invalid`);
    expect(after.customerName).toBeNull();
    expect(after.customerCpfEncrypted).toBeNull();
    expect((after.shippingAddress as { anonymized?: boolean }).anonymized).toBe(true);

    // Usuário: PII zerada + soft-delete.
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.email).toBe(`anonymized+${userId}@anonymized.invalid`);
    expect(user.fullName).toBeNull();
    expect(user.phone).toBeNull();
    expect(user.cpfEncrypted).toBeNull();
    expect(user.cpfLast4).toBeNull();
    expect(user.deletedAt).not.toBeNull();

    // Sessões e endereços apagados.
    expect(await db.session.count({ where: { userId } })).toBe(0);
    expect(await db.address.count({ where: { userId } })).toBe(0);
  });

  it("também anonimiza pedidos de convidado com o mesmo e-mail do titular", async () => {
    const email = "guest-then-user@example.com";
    const { userId } = await paidOrderForUser(email);
    // Pedido feito como CONVIDADO (userId nulo) com o mesmo e-mail, antes da conta.
    const guestOrder = await db.order.create({
      data: {
        orderNumber: "SRN-2026-990001",
        email,
        customerName: "Alice Silva",
        customerCpfEncrypted: "1.aaa.bbb.ccc",
        subtotalCents: 1000,
        totalCents: 1000,
        shippingAddress: { city: "São Paulo", cep: "01311000" },
      },
    });

    const result = await anonymizeUser(userId);
    expect(result.ordersRetained).toBe(2); // o pago (logado) + o de convidado

    const after = await db.order.findUniqueOrThrow({ where: { id: guestOrder.id } });
    expect(after.email).toBe(`anonymized+${userId}@anonymized.invalid`);
    expect(after.customerName).toBeNull();
    expect(after.customerCpfEncrypted).toBeNull();
  });

  it("é idempotente (rodar de novo não reprocessa)", async () => {
    const { userId } = await paidOrderForUser("twice@example.com");
    await anonymizeUser(userId);
    const second = await anonymizeUser(userId);
    expect(second.alreadyAnonymized).toBe(true);
    expect(second.ordersRetained).toBe(1);
  });

  it("bloqueia o login após anonimizar", async () => {
    const email = "nologin@example.com";
    const { userId } = await paidOrderForUser(email);
    await anonymizeUser(userId);
    const res = await login(
      req("/api/auth/login", {
        method: "POST",
        body: { email, password: "senha-super-123" },
      }),
    );
    expect(res.status).toBe(401); // credenciais inválidas (deletedAt barra)
  });
});

// ── Sweep de manutenção ───────────────────────────────────────────────────────
describe("sweep — pedidos pendentes vencidos", () => {
  async function makeOrder(over: Record<string, unknown>) {
    return db.order.create({
      data: {
        orderNumber: `SRN-2026-${Math.floor(Math.random() * 1e6)
          .toString()
          .padStart(6, "0")}`,
        email: "x@example.com",
        subtotalCents: 1000,
        totalCents: 1000,
        shippingAddress: {},
        ...over,
      },
    });
  }

  it("cancela PENDING antigo, preserva PENDING recente e PAID antigo", async () => {
    const old = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const stale = await makeOrder({ status: OrderStatus.PENDING_PAYMENT, placedAt: old });
    await db.payment.create({
      data: {
        orderId: stale.id,
        provider: "mock",
        method: "PIX",
        status: PaymentStatus.PENDING,
        amountCents: 1000,
      },
    });
    const fresh = await makeOrder({ status: OrderStatus.PENDING_PAYMENT });
    const paidOld = await makeOrder({ status: OrderStatus.PAID, placedAt: old });

    const result = await sweepExpiredPendingOrders();
    expect(result.canceledOrders).toBe(1);
    expect(result.reconciledPaidOrders).toBe(0);
    expect(result.skippedOrders).toBe(0);

    expect((await db.order.findUniqueOrThrow({ where: { id: stale.id } })).status).toBe(
      OrderStatus.CANCELED,
    );
    expect((await db.order.findUniqueOrThrow({ where: { id: fresh.id } })).status).toBe(
      OrderStatus.PENDING_PAYMENT,
    );
    expect((await db.order.findUniqueOrThrow({ where: { id: paidOld.id } })).status).toBe(
      OrderStatus.PAID,
    );
    // O pagamento pendente do pedido cancelado vira EXPIRED.
    const pay = await db.payment.findFirstOrThrow({ where: { orderId: stale.id } });
    expect(pay.status).toBe(PaymentStatus.EXPIRED);
    // Registrou a transição no histórico.
    const hist = await db.orderStatusHistory.findFirst({
      where: { orderId: stale.id, toStatus: OrderStatus.CANCELED },
    });
    expect(hist).not.toBeNull();
  });

  it("reconciliação: gateway diz PAGO (webhook perdido) → PAID + estoque + e-mail, nunca cancela", async () => {
    const variant = await seedVariant("SWEEP-PAID");
    const old = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const order = await makeOrder({
      status: OrderStatus.PENDING_PAYMENT,
      placedAt: old,
      items: {
        create: {
          variantId: variant.id,
          sku: variant.sku,
          productName: "Óculos",
          quantity: 1,
          unitPriceCents: 1000,
          totalCents: 1000,
        },
      },
    });
    const payment = await db.payment.create({
      data: {
        orderId: order.id,
        provider: "mock",
        method: "CREDIT_CARD",
        status: PaymentStatus.PENDING,
        amountCents: 1000,
        externalId: "mock_ch_sweeppaid",
      },
    });
    const stockBefore = (
      await db.productVariant.findUniqueOrThrow({ where: { id: variant.id } })
    ).stockQuantity;
    clearSentEmails();

    const result = await sweepExpiredPendingOrders({
      deps: { getStatus: async () => PaymentStatus.PAID },
    });
    expect(result.reconciledPaidOrders).toBe(1);
    expect(result.canceledOrders).toBe(0);

    const after = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(after.status).toBe(OrderStatus.PAID);
    const pay = await db.payment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(pay.status).toBe(PaymentStatus.PAID);
    // Caminho ÚNICO de confirmação: estoque baixou e e-mail saiu.
    const stockAfter = (
      await db.productVariant.findUniqueOrThrow({ where: { id: variant.id } })
    ).stockQuantity;
    expect(stockAfter).toBe(stockBefore - 1);
    expect(sentEmails.some((m) => m.subject.includes(after.orderNumber))).toBe(true);
  });

  it("fail-safe: consulta ao gateway FALHA → pedido pulado, segue PENDING", async () => {
    const old = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const order = await makeOrder({
      status: OrderStatus.PENDING_PAYMENT,
      placedAt: old,
    });
    await db.payment.create({
      data: {
        orderId: order.id,
        provider: "mock",
        method: "PIX",
        status: PaymentStatus.PENDING,
        amountCents: 1000,
        externalId: "mock_ch_gwdown",
      },
    });

    const result = await sweepExpiredPendingOrders({
      deps: {
        getStatus: async () => {
          throw new Error("gateway fora do ar");
        },
      },
    });
    expect(result.skippedOrders).toBe(1);
    expect(result.canceledOrders).toBe(0);
    // NUNCA cancela às cegas: o pedido fica para a próxima varredura.
    expect(
      (await db.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    ).toBe(OrderStatus.PENDING_PAYMENT);
  });

  it("gateway diz FAILED → cancela com payment FAILED (não EXPIRED)", async () => {
    const old = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const order = await makeOrder({
      status: OrderStatus.PENDING_PAYMENT,
      placedAt: old,
    });
    const payment = await db.payment.create({
      data: {
        orderId: order.id,
        provider: "mock",
        method: "CREDIT_CARD",
        status: PaymentStatus.PENDING,
        amountCents: 1000,
        externalId: "mock_ch_failed",
      },
    });

    const result = await sweepExpiredPendingOrders({
      deps: { getStatus: async () => PaymentStatus.FAILED },
    });
    expect(result.canceledOrders).toBe(1);
    expect(
      (await db.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    ).toBe(OrderStatus.CANCELED);
    expect(
      (await db.payment.findUniqueOrThrow({ where: { id: payment.id } })).status,
    ).toBe(PaymentStatus.FAILED);
  });
});

describe("sweep — carrinhos de convidado abandonados", () => {
  const backdate = (id: string) => {
    const old = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    return db.$executeRaw`UPDATE "Cart" SET "updatedAt" = ${old} WHERE id = ${id}`;
  };

  it("apaga convidado velho sem item recente; preserva o com item recente e o de usuário", async () => {
    const variant = await seedVariant("CART-SWEEP");

    // (1) convidado velho e vazio → cai.
    const stale = await db.cart.create({ data: {} });
    await backdate(stale.id);

    // (2) convidado velho MAS com item recente (item.updatedAt = agora) → preservado.
    const active = await db.cart.create({
      data: { items: { create: { variantId: variant.id, quantity: 1 } } },
    });
    await backdate(active.id);

    // (3) usuário logado, mesmo velho → nunca cai (userId não-nulo).
    const user = await db.user.create({
      data: { email: "cartowner@example.com", passwordHash: "x" },
    });
    const userCart = await db.cart.create({ data: { userId: user.id } });
    await backdate(userCart.id);

    const deleted = await sweepAbandonedGuestCarts();
    expect(deleted).toBe(1);
    expect(await db.cart.findUnique({ where: { id: stale.id } })).toBeNull();
    expect(await db.cart.findUnique({ where: { id: active.id } })).not.toBeNull();
    expect(await db.cart.findUnique({ where: { id: userCart.id } })).not.toBeNull();
  });
});

// ── Rota de cron protegida ────────────────────────────────────────────────────
describe("POST /api/cron/sweep", () => {
  const secret = process.env.CRON_SECRET!;

  it("Bearer correto → 200 com o resumo", async () => {
    const res = await sweepRoute(
      req("/api/cron/sweep", {
        method: "POST",
        headers: { authorization: `Bearer ${secret}` },
        origin: false,
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveProperty("canceledOrders");
    expect(body.data).toHaveProperty("deletedGuestCarts");
  });

  it("Bearer errado → 401", async () => {
    const res = await sweepRoute(
      req("/api/cron/sweep", {
        method: "POST",
        headers: { authorization: "Bearer errado" },
        origin: false,
      }),
    );
    expect(res.status).toBe(401);
  });

  it("sem Authorization → 401", async () => {
    const res = await sweepRoute(
      req("/api/cron/sweep", { method: "POST", origin: false }),
    );
    expect(res.status).toBe(401);
  });
});
