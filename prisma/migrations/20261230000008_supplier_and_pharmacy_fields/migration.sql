-- AlterTable: Add country to Pharmacy (defaults to India)
ALTER TABLE "Pharmacy" ADD COLUMN "country" TEXT DEFAULT 'India';

-- AlterTable: Add DL number, location, credit/payment terms, bank details, and UPI ID to Supplier
ALTER TABLE "Supplier"
  ADD COLUMN "dlNumber" TEXT,
  ADD COLUMN "city" TEXT,
  ADD COLUMN "state" TEXT,
  ADD COLUMN "country" TEXT DEFAULT 'India',
  ADD COLUMN "creditPeriodDays" INTEGER,
  ADD COLUMN "paymentTerms" TEXT,
  ADD COLUMN "bankName" TEXT,
  ADD COLUMN "bankAccountNumber" TEXT,
  ADD COLUMN "bankIfscCode" TEXT,
  ADD COLUMN "upiId" TEXT;
