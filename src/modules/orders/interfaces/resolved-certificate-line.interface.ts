import { CertificateSaleTerms } from '../../loyalty/interfaces/certificate-sale-terms.interface.js';

/** A certificate of a sale request resolved against its template and seller. */
export interface ResolvedCertificateLine {
  terms: CertificateSaleTerms;
  sellerStaffId: string | null;
  sellerName: string | null;
}
