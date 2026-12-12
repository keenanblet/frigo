/** « 1 aliment », « 8 aliments » (0 et 1 au singulier, comme en français). */
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${Math.abs(count) < 2 ? one : many}`;
}

const quantityFormat = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2, useGrouping: false });

/** « ×6 », « 500 g », « 1,5 L ». */
export function formatQuantity(quantity: number, unit: string | null): string {
  const value = quantityFormat.format(quantity);
  return unit ? `${value} ${unit}` : `×${value}`;
}
