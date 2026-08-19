-- AlterTable
ALTER TABLE "GatewayInstallation" ADD COLUMN     "installHashEncrypted" TEXT,
ADD COLUMN     "installHashExpiresAt" TIMESTAMP(3);
