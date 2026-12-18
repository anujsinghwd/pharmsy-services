-- CreateEnum
CREATE TYPE "IntegrationProvider" AS ENUM ('CLOUDINARY');

-- CreateTable
CREATE TABLE "PharmacyIntegration" (
    "id" TEXT NOT NULL,
    "pharmacyId" TEXT NOT NULL,
    "provider" "IntegrationProvider" NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "publicConfig" JSONB NOT NULL DEFAULT '{}',
    "encryptedSecret" TEXT,
    "lastTestedAt" TIMESTAMP(3),
    "lastTestStatus" TEXT,
    "lastTestMessage" TEXT,
    "configuredById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PharmacyIntegration_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PharmacyIntegration_pharmacyId_idx" ON "PharmacyIntegration"("pharmacyId");

-- CreateIndex
CREATE UNIQUE INDEX "PharmacyIntegration_pharmacyId_provider_key" ON "PharmacyIntegration"("pharmacyId", "provider");

-- AddForeignKey
ALTER TABLE "PharmacyIntegration" ADD CONSTRAINT "PharmacyIntegration_pharmacyId_fkey" FOREIGN KEY ("pharmacyId") REFERENCES "Pharmacy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PharmacyIntegration" ADD CONSTRAINT "PharmacyIntegration_configuredById_fkey" FOREIGN KEY ("configuredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
