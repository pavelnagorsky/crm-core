import { AbonementSaleTerms } from '../../loyalty/interfaces/abonement-sale-terms.interface.js';

/** An abonement of a sale request resolved against its template and seller. */
export interface ResolvedAbonementLine {
  terms: AbonementSaleTerms;
  sellerStaffId: string | null;
  sellerName: string | null;
}
