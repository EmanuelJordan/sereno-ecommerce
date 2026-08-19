import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { hash } from "@node-rs/argon2";
import {
  PrismaClient,
  DiscountType,
  StockMovementReason,
} from "../src/generated/prisma/client";

/**
 * Seed do Sereno — idempotente (pode rodar várias vezes sem duplicar).
 *
 * Cria: categorias, produtos + variações (com carga inicial de estoque no ledger),
 * um usuário admin e o cupom de boas-vindas BEMVINDO10.
 *
 * Roda via `pnpm db:seed` (que chama `tsx prisma/seed.ts` — ver prisma.config.ts).
 * Usa um PrismaClient próprio com import relativo (o alias `@/` não resolve no tsx).
 */

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL ausente — configure o .env antes de rodar o seed.");
}

const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

// ── Catálogo ────────────────────────────────────────────────────────────────
// Dinheiro sempre em centavos inteiros.

type SeedVariant = {
  sku: string;
  name: string;
  color: string;
  priceCents: number;
  compareAtPriceCents?: number;
  stock: number;
};

type SeedProduct = {
  slug: string;
  name: string;
  description: string;
  featured?: boolean;
  images: string[];
  variants: SeedVariant[];
};

type SeedCategory = {
  slug: string;
  name: string;
  description: string;
  sortOrder: number;
  products: SeedProduct[];
};

// Slugs de catálogos anteriores, aposentados quando o catálogo seguinte entrou
// (fictício das fases 0–10; Cruisers substituídos pelos Blueblocker reais em
// 2026-08-05). Marcados inactive (não deletados) para preservar FKs de
// pedidos históricos; o updateMany só toca estes slugs, nunca produtos do admin.
const RETIRED_SLUGS = [
  "sereno-noturno",
  "sereno-repouso",
  "sereno-foco",
  "sereno-clip-on",
  "cruiser-70",
  "cruiser-95",
];

// Catálogo REAL (2026-08-05). Sem porcentagem de bloqueio na copy: os números
// do fornecedor ainda não foram confirmados por escrito — nenhuma alegação
// não comprovada entra no site (CDC). Estoques informados pelo titular.
const CATEGORIES: SeedCategory[] = [
  {
    slug: "para-telas",
    name: "Para telas",
    description:
      "Lentes laranja de bloqueio de luz azul para o dia inteiro em frente às telas.",
    sortOrder: 1,
    products: [
      {
        slug: "blue-blocker-poente",
        name: "Blueblocker Poente",
        description:
          "Armação redonda em acetato preto com lente laranja de bloqueio de luz azul. " +
          "Feita para acompanhar o dia inteiro em frente às telas: a cor quente do poente entre você e a luz fria do computador e do celular.",
        // 1ª foto = vitrine (45°); frontal e de baixo pra cima só na galeria da PDP.
        images: [
          "/produtos/blue-blocker-poente.jpg",
          "/produtos/blue-blocker-poente-frontal.jpg",
          "/produtos/blue-blocker-poente-baixo.jpg",
        ],
        variants: [
          {
            sku: "SRN-BBP-PRT",
            name: "Preto",
            color: "Preto",
            priceCents: 27990, // R$ 279,90
            stock: 15,
          },
        ],
      },
    ],
  },
  {
    slug: "para-dormir",
    name: "Para dormir",
    description:
      "Lentes vermelhas de bloqueio de luz azul para as horas antes de dormir.",
    sortOrder: 2,
    products: [
      {
        slug: "blue-blocker-ruby",
        name: "Blueblocker Ruby",
        description:
          "Armação redonda em acetato preto com lente vermelha, a mais intensa da casa. " +
          "Para as horas antes de dormir: o vermelho profundo dá ao corpo o sinal de escuridão de que ele precisa para desligar no ritmo certo.",
        featured: true,
        // 1ª foto = vitrine (45°); frontal e de baixo pra cima só na galeria da PDP.
        images: [
          "/produtos/blue-blocker-ruby.jpg",
          "/produtos/blue-blocker-ruby-frontal.jpg",
          "/produtos/blue-blocker-ruby-baixo.jpg",
        ],
        variants: [
          {
            sku: "SRN-BBR-PRT",
            name: "Preto",
            color: "Preto",
            priceCents: 27990, // R$ 279,90
            stock: 35,
          },
        ],
      },
    ],
  },
];

async function seedCatalog(): Promise<{ products: number; variants: number }> {
  let productCount = 0;
  let variantCount = 0;

  await db.product.updateMany({
    where: { slug: { in: RETIRED_SLUGS } },
    data: { active: false },
  });

  for (const cat of CATEGORIES) {
    const category = await db.category.upsert({
      where: { slug: cat.slug },
      update: { name: cat.name, description: cat.description, sortOrder: cat.sortOrder },
      create: {
        slug: cat.slug,
        name: cat.name,
        description: cat.description,
        sortOrder: cat.sortOrder,
      },
    });

    for (const prod of cat.products) {
      const product = await db.product.upsert({
        where: { slug: prod.slug },
        update: {
          name: prod.name,
          description: prod.description,
          featured: prod.featured ?? false,
          images: prod.images,
          categoryId: category.id,
        },
        create: {
          slug: prod.slug,
          name: prod.name,
          description: prod.description,
          featured: prod.featured ?? false,
          images: prod.images,
          categoryId: category.id,
        },
      });
      productCount++;

      for (let i = 0; i < prod.variants.length; i++) {
        const v = prod.variants[i]!;
        const existing = await db.productVariant.findUnique({ where: { sku: v.sku } });

        if (!existing) {
          // Nova variação: cria com o estoque inicial E registra o movimento no ledger.
          await db.productVariant.create({
            data: {
              productId: product.id,
              sku: v.sku,
              name: v.name,
              color: v.color,
              priceCents: v.priceCents,
              compareAtPriceCents: v.compareAtPriceCents ?? null,
              stockQuantity: v.stock,
              position: i,
              stockMovements: {
                create: {
                  delta: v.stock,
                  reason: StockMovementReason.INITIAL,
                  note: "Carga inicial de estoque (seed).",
                },
              },
            },
          });
        } else {
          // Já existe: atualiza dados comerciais, mas NÃO mexe no estoque real
          // (evita sobrescrever o saldo e duplicar movimentos ao re-rodar o seed).
          await db.productVariant.update({
            where: { sku: v.sku },
            data: {
              productId: product.id,
              name: v.name,
              color: v.color,
              priceCents: v.priceCents,
              compareAtPriceCents: v.compareAtPriceCents ?? null,
              position: i,
            },
          });
        }
        variantCount++;
      }
    }
  }

  return { products: productCount, variants: variantCount };
}

async function seedAdmin(): Promise<string> {
  // Em produção, NUNCA cair no admin/senha padrão (visível no código-fonte):
  // exige credenciais explícitas, senão aborta. Em dev usa os padrões locais.
  if (process.env.NODE_ENV === "production") {
    if (!process.env.SEED_ADMIN_EMAIL || !process.env.SEED_ADMIN_PASSWORD) {
      throw new Error(
        "Seed em produção exige SEED_ADMIN_EMAIL e SEED_ADMIN_PASSWORD definidos — " +
          "recuso criar admin com credenciais padrão.",
      );
    }
  }

  const email = (process.env.SEED_ADMIN_EMAIL ?? "admin@sereno.com.br").toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD ?? "sereno-admin-dev";

  // Argon2id (padrão do @node-rs/argon2). A Fase 2 centraliza isto em
  // src/server/auth/password.ts; o verify não exige os mesmos params (ficam no hash).
  const passwordHash = await hash(password);

  await db.user.upsert({
    where: { email },
    update: { role: "ADMIN" },
    create: {
      email,
      passwordHash,
      role: "ADMIN",
      fullName: "Administração Sereno",
      termsAcceptedAt: new Date(),
    },
  });

  return email;
}

async function seedCoupon(): Promise<string> {
  const code = "BEMVINDO10";
  await db.coupon.upsert({
    where: { code },
    update: {},
    create: {
      code,
      description: "10% de desconto na primeira compra (até R$ 50).",
      discountType: DiscountType.PERCENTAGE,
      discountValue: 10, // 10%
      maxDiscountCents: 5000, // teto de R$ 50,00
      minOrderCents: 0,
      maxRedemptions: null, // ilimitado no total
      maxRedemptionsPerUser: 1,
      firstOrderOnly: true,
      active: true,
    },
  });
  return code;
}

async function main() {
  console.log("🌱 Seed Sereno — iniciando…");

  const catalog = await seedCatalog();
  console.log(`   ✓ Catálogo: ${catalog.products} produtos, ${catalog.variants} variações`);

  const adminEmail = await seedAdmin();
  console.log(`   ✓ Admin: ${adminEmail}`);

  const couponCode = await seedCoupon();
  console.log(`   ✓ Cupom: ${couponCode}`);

  console.log("🌱 Seed concluído.");
}

main()
  .catch((err) => {
    console.error("❌ Seed falhou:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
