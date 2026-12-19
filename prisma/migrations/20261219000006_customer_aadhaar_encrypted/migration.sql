-- AlterTable: Store customer Aadhaar numbers encrypted (AES-256-GCM) with masked last-4 and tenant-scoped HMAC-SHA256 blind index
ALTER TABLE "Customer"
  ADD COLUMN "aadhaarEncrypted" TEXT,
  ADD COLUMN "aadhaarLast4" VARCHAR(4),
  ADD COLUMN "aadhaarHash" VARCHAR(64);

-- CreateIndex
CREATE INDEX "Customer_pharmacyId_aadhaarHash_idx" ON "Customer"("pharmacyId", "aadhaarHash");
