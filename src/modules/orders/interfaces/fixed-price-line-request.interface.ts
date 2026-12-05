/** A line of a sale request with its own price: a certificate or an abonement. */
export interface FixedPriceLineRequest {
  templateId: string;
  sellerStaffId?: string | null;
}
