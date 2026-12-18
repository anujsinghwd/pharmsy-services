-- AlterTable
ALTER TABLE "Pharmacy" ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true;

-- CreateIndex
CREATE INDEX "Customer_pharmacyId_isDefaultCash_idx" ON "Customer"("pharmacyId", "isDefaultCash");

-- CreateIndex
CREATE INDEX "Payment_pharmacyId_paymentDate_idx" ON "Payment"("pharmacyId", "paymentDate");

-- CreateIndex
CREATE INDEX "PurchaseInvoice_pharmacyId_invoiceDate_idx" ON "PurchaseInvoice"("pharmacyId", "invoiceDate");

-- CreateIndex
CREATE INDEX "PurchaseReturn_pharmacyId_returnDate_idx" ON "PurchaseReturn"("pharmacyId", "returnDate");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReturn_pharmacyId_returnNumber_key" ON "PurchaseReturn"("pharmacyId", "returnNumber");

-- CreateIndex
CREATE INDEX "SalesReturn_pharmacyId_returnDate_idx" ON "SalesReturn"("pharmacyId", "returnDate");

-- CreateIndex
CREATE UNIQUE INDEX "SalesReturn_pharmacyId_returnNumber_key" ON "SalesReturn"("pharmacyId", "returnNumber");

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_pharmacyId_fkey" FOREIGN KEY ("pharmacyId") REFERENCES "Pharmacy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

