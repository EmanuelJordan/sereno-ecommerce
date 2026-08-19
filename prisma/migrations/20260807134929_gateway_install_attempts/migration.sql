/*
  Warnings:

  - You are about to drop the column `installHashEncrypted` on the `GatewayInstallation` table. All the data in the column will be lost.
  - You are about to drop the column `installHashExpiresAt` on the `GatewayInstallation` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "GatewayInstallation" DROP COLUMN "installHashEncrypted",
DROP COLUMN "installHashExpiresAt";

-- CreateTable
CREATE TABLE "GatewayInstallAttempt" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'appmax',
    "externalKey" TEXT NOT NULL,
    "installHashEncrypted" TEXT NOT NULL,
    "hashExpiresAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GatewayInstallAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GatewayInstallAttempt_externalKey_key" ON "GatewayInstallAttempt"("externalKey");

-- CreateIndex
CREATE INDEX "GatewayInstallAttempt_provider_createdAt_idx" ON "GatewayInstallAttempt"("provider", "createdAt");
