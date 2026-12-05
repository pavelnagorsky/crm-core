import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { AbonementSaleTerms } from './abonement-sale-terms.interface.js';

/** A confirmed ABONEMENT order line to turn into an ACTIVE abonement of the sale client. */
export interface IssueAbonementInput {
  brandId: string;
  /** The owner: the client of the sale. */
  clientId: string;
  /** From `LoyaltyFacade.resolveAbonementTemplateForSale`. */
  terms: AbonementSaleTerms;
  currency: string;
  /** Location of the sale; its zone counts the term. */
  soldLocationId: string;
  timezone: string;
  orderId: string;
  orderItemId: string;
  sellerStaffId: string | null;
  /** occurredAt of the sale: ISSUE, CLIENT_LINKED and, with ON_SALE, START. */
  issuedAt: Date;
  actor: AuditActor;
}
