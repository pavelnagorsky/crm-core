const QUANTITY_FORMAT = new Intl.NumberFormat('ru-RU', {
  maximumFractionDigits: 3,
});

/** «2», «1,5»: stock as people write it. */
export function quantityText(value: string): string {
  return QUANTITY_FORMAT.format(Number(value));
}
