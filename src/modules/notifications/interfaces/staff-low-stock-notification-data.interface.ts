/** A product line of the low stock email; quantities already in human form («2», «1,5»). */
export interface StaffLowStockEmailProduct {
  name: string;
  /** ProductUnit: the short unit is picked by it. */
  unit: string;
  quantityOnHand: string;
  reorderLevel: string;
}

export interface StaffLowStockNotificationData {
  recipientEmail: string;
  recipientFirstName: string | null;
  locationId: string;
  /** Named when the recipient works in more than one location. */
  locationName: string | null;
  /** ONE or MANY: picks the subject and the text. */
  variant: 'ONE' | 'MANY';
  /** The first product: named in the subject of ONE. */
  productName: string;
  /** The first products by name. */
  products: StaffLowStockEmailProduct[];
  /** Products left out of the list. */
  moreCount: number;
  /** The location's stock filtered to low stock. */
  stockUrl: string;
}
