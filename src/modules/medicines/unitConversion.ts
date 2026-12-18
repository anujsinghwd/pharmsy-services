/**
 * Shared unit-conversion helpers so purchasing, inventory, and sales
 * apply identical base-unit <-> selling-unit conversions and pricing.
 *
 * Convention:
 * - Batch & Medicine prices (mrp, purchasePrice, sellingPrice) are per `sellingUnit`
 *   (e.g. per Strip / Bottle / Box).
 * - Inventory stock quantities (availableQtyBaseUnits, movement deltas) are stored
 *   in `baseUnit` (e.g. Tablets / Capsules / ml).
 */

export function toBaseUnits(
  qty: number,
  conversionFactor: number,
  isBaseUnit: boolean,
): number {
  const factor = Math.max(1, conversionFactor);
  return isBaseUnit ? qty : qty * factor;
}

export function toBaseUnitPrice(
  sellingUnitPrice: number,
  conversionFactor: number,
): number {
  const factor = Math.max(1, conversionFactor);
  return sellingUnitPrice / factor;
}

export function formatUnitBreakdown(
  totalBaseUnits: number,
  conversionFactor: number,
  sellingUnit: string,
  baseUnit: string,
): string {
  const factor = Math.max(1, conversionFactor);
  if (factor === 1) {
    return `${totalBaseUnits} ${baseUnit}(s)`;
  }
  const fullSellingUnits = Math.floor(totalBaseUnits / factor);
  const looseBaseUnits = totalBaseUnits % factor;
  if (looseBaseUnits === 0) {
    return `${fullSellingUnits} ${sellingUnit}(s) (${totalBaseUnits} ${baseUnit}s)`;
  }
  return `${fullSellingUnits} ${sellingUnit}(s) + ${looseBaseUnits} ${baseUnit}(s) (${totalBaseUnits} ${baseUnit}s)`;
}
