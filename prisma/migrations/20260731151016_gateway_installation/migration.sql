-- CreateTable
CREATE TABLE "GatewayInstallation" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "externalKey" TEXT NOT NULL,
    "externalId" TEXT,
    "appId" TEXT,
    "siteId" TEXT,
    "clientId" TEXT,
    "clientSecretEncrypted" TEXT,
    "installedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GatewayInstallation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GatewayInstallation_provider_key" ON "GatewayInstallation"("provider");
