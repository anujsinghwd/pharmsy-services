-- PRD 5.6 & 5.7: Negative stock must not be allowed at the database level
ALTER TABLE "MedicineBatch"
  ADD CONSTRAINT "MedicineBatch_availableQtyBaseUnits_non_negative"
  CHECK ("availableQtyBaseUnits" >= 0);

ALTER TABLE "MedicineBatch"
  ADD CONSTRAINT "MedicineBatch_nonSellableQtyBaseUnits_non_negative"
  CHECK ("nonSellableQtyBaseUnits" >= 0);
