import { defineDomainEvent } from '../../domain-events/define-domain-event.js';
import type { AccountVoidedForSaleData } from '../interfaces/account-voided-for-sale-data.interface.js';

/**
 * A payment spent a certificate: the ledger publishes it with the REDEEM line, except when the
 * payment replaces one that spent the same amount of it. Subject: `LOYALTY_ACCOUNT`; location of
 * the payment.
 */
export const CertificateRedeemed = defineDomainEvent<{
  accountId: string;
  /** What this payment took, decimal with two digits: `15.00`. */
  amount: string;
  paymentOperationId: string;
}>('loyalty.certificate-redeemed');

/**
 * The certificate ends within 14 days with money left: the client is told once per last day
 * (`LoyaltyAccount.expiringNoticeFor`). Subject: `LOYALTY_ACCOUNT`; the sale location.
 */
export const CertificateExpiring = defineDomainEvent<{
  accountId: string;
  /** The balance when the job ran, decimal with two digits. */
  balance: string;
  /** The last valid day `YYYY-MM-DD`. */
  validUntil: string;
}>('loyalty.certificate-expiring');

/**
 * Manual operations on a certificate and its end of term, for the journal. Subject:
 * `LOYALTY_ACCOUNT`; brand of the certificate, no location.
 */

/** Linked to another client of the brand, or unlinked (`clientId` null). */
export const CertificateClientChanged = defineDomainEvent<{
  accountId: string;
  clientId: string | null;
}>('loyalty.certificate-client-changed');

/** The last valid day moved later; `validUntil` is a calendar day `YYYY-MM-DD`. */
export const CertificateExtended = defineDomainEvent<{
  accountId: string;
  validUntil: string;
}>('loyalty.certificate-extended');

/** The whole balance voided by hand, maybe with a money refund. */
export const CertificateVoided = defineDomainEvent<{
  accountId: string;
}>('loyalty.certificate-voided');

/**
 * An abonement voided with the void of the sale that sold it (`voidForSale`). Bookings take its
 * future visits off it. Subject: `LOYALTY_ACCOUNT`; the sale location.
 */
export const AbonementVoided = defineDomainEvent<AccountVoidedForSaleData>(
  'loyalty.abonement-voided',
);

/** The term ended with a balance left: it burnt. Actor SYSTEM. */
export const CertificateExpired = defineDomainEvent<{
  accountId: string;
}>('loyalty.certificate-expired');

/** Certificate templates of a brand. Subject: `CERTIFICATE_TEMPLATE`. */

export const CertificateTemplateCreated = defineDomainEvent<{
  templateId: string;
}>('loyalty.certificate-template-created');

export const CertificateTemplateUpdated = defineDomainEvent<{
  templateId: string;
}>('loyalty.certificate-template-updated');

export const CertificateTemplateDeleted = defineDomainEvent<{
  templateId: string;
}>('loyalty.certificate-template-deleted');

/**
 * Abonement templates and settings of a brand (docs/loyalty-stage3-api.md, section 12). Subject:
 * `ABONEMENT_TEMPLATE` for a template, `BRAND` for the settings. Events of sold abonements are in
 * `loyalty-abonements/events/abonement.events.ts`.
 */

export const AbonementTemplateCreated = defineDomainEvent<{
  templateId: string;
}>('loyalty.abonement-template-created');

export const AbonementTemplateUpdated = defineDomainEvent<{
  templateId: string;
}>('loyalty.abonement-template-updated');

export const AbonementTemplateDeleted = defineDomainEvent<{
  templateId: string;
}>('loyalty.abonement-template-deleted');

export const AbonementSettingsUpdated = defineDomainEvent<{
  noShowWritesOff: boolean;
}>('loyalty.abonement-settings-updated');
