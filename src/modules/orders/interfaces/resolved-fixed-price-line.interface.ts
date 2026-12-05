/** A fixed-price line of a sale request resolved against its template and seller. */
export interface ResolvedFixedPriceLine<TTerms> {
  terms: TTerms;
  sellerStaffId: string | null;
  sellerName: string | null;
}
