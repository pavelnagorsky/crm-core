export enum InventorySearchOrderBy {
  NAME = 'name',
  QUANTITY_ON_HAND = 'quantityOnHand',
  STOCK_VALUE = 'stockValue',
  UPDATED_AT = 'updatedAt',
  /** Days the stock lasts; products with no outflow go last. */
  DAYS_LEFT = 'daysLeft',
  OUTFLOW_LAST_30_DAYS = 'outflowLast30Days',
}
