import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { CertificateSaleTerms } from './certificate-sale-terms.interface.js';

/** A confirmed CERTIFICATE order line to turn into an ACTIVE certificate. */
export interface IssueCertificateInput {
  brandId: string;
  /** From `LoyaltyFacade.resolveTemplateForSale`. */
  terms: CertificateSaleTerms;
  currency: string;
  /** Location of the sale; its zone counts validity and expiry. */
  soldLocationId: string;
  timezone: string;
  orderId: string;
  orderItemId: string;
  sellerStaffId: string | null;
  /** occurredAt of the sale: the ISSUE line and the start of validity. */
  issuedAt: Date;
  actor: AuditActor;
}
