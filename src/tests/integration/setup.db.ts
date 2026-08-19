// Segundo setupFile: agora é seguro ligar o Prisma (o DATABASE_URL já aponta
// para `sereno_test`, trocado em setup.env.ts). Zera o banco antes de cada teste.
import { afterAll, beforeEach } from "vitest";
import { db } from "@/server/db";
import { truncateAll } from "./truncate";

beforeEach(async () => {
  await truncateAll(db);
});

afterAll(async () => {
  await db.$disconnect();
});
