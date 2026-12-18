-- CreateEnum
CREATE TYPE "DocumentCategory" AS ENUM (
    'DRUG_LICENSE_20',
    'DRUG_LICENSE_21',
    'PHARMACIST_REGISTRATION',
    'GST_CERTIFICATE',
    'SHOP_ESTABLISHMENT',
    'FSSAI_LICENSE',
    'TRADE_LICENSE',
    'FIRE_NOC',
    'BMW_AUTHORIZATION',
    'LEASE_AGREEMENT',
    'INSURANCE_POLICY',
    'NARCOTIC_PERMIT',
    'PAN_TAN',
    'OTHER'
);

-- CreateTable
CREATE TABLE "BusinessDocument" (
    "id" TEXT NOT NULL,
    "pharmacyId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" "DocumentCategory" NOT NULL,
    "documentNumber" TEXT,
    "issuingAuthority" TEXT,
    "holderName" TEXT,
    "issueDate" DATE,
    "expiryDate" DATE,
    "reminderDays" INTEGER NOT NULL DEFAULT 30,
    "notes" TEXT,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSizeBytes" INTEGER NOT NULL,
    "cloudinaryPublicId" TEXT NOT NULL,
    "cloudinaryUrl" TEXT NOT NULL,
    "cloudinaryResourceType" TEXT NOT NULL DEFAULT 'image',
    "cloudinaryFormat" TEXT,
    "uploadedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BusinessDocument_pharmacyId_expiryDate_idx" ON "BusinessDocument"("pharmacyId", "expiryDate");

-- CreateIndex
CREATE INDEX "BusinessDocument_pharmacyId_category_idx" ON "BusinessDocument"("pharmacyId", "category");

-- AddForeignKey
ALTER TABLE "BusinessDocument" ADD CONSTRAINT "BusinessDocument_pharmacyId_fkey" FOREIGN KEY ("pharmacyId") REFERENCES "Pharmacy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessDocument" ADD CONSTRAINT "BusinessDocument_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
