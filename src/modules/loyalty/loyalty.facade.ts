import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { CertificateNoticeRow } from './constants/certificate-notice.include.js';
import { IFrontendConfig } from '../../config/interfaces/frontend-config.interface.js';
import { AppException } from '../../shared/exceptions/app.exception.js';
import { CertificateLedgerRange } from './interfaces/certificate-ledger-range.interface.js';
import { AbonementRedeemedHere } from './interfaces/abonement-redeemed-here.interface.js';
import { CertificateMovement } from './interfaces/certificate-movement.interface.js';
import { CertificateRedeemedHere } from './interfaces/certificate-redeemed-here.interface.js';
import { CertificateRevenueSeriesRange } from './interfaces/certificate-revenue-series-range.interface.js';
import { CertificateRevenueSeriesRow } from './interfaces/certificate-revenue-series-row.interface.js';
import { PublicCertificateCheck } from './interfaces/public-certificate-check.interface.js';
import { CertificateUnusableReason } from './enums/certificate-unusable-reason.enum.js';
import { CertificateIneligibility } from './interfaces/certificate-ineligibility.interface.js';
import { CertificateRedeemCheck } from './interfaces/certificate-redeem-check.interface.js';
import { CertificateSaleTerms } from './interfaces/certificate-sale-terms.interface.js';
import { ChangeAccountClientInput } from './interfaces/change-account-client-input.interface.js';
import { ExtendAccountInput } from './interfaces/extend-account-input.interface.js';
import { AbonementFreezeResult } from './interfaces/abonement-freeze-result.interface.js';
import { AbonementVisitInput } from './interfaces/abonement-visit-input.interface.js';
import { AbonementVisitResult } from './interfaces/abonement-visit-result.interface.js';
import { AbonementVisitReversalInput } from './interfaces/abonement-visit-reversal-input.interface.js';
import { AbonementWriteOffInput } from './interfaces/abonement-write-off-input.interface.js';
import { EndAbonementFreezeInput } from './interfaces/end-abonement-freeze-input.interface.js';
import { FreezeAbonementInput } from './interfaces/freeze-abonement-input.interface.js';
import { IssueAbonementInput } from './interfaces/issue-abonement-input.interface.js';
import { StartAbonementInput } from './interfaces/start-abonement-input.interface.js';
import { IssueCertificateInput } from './interfaces/issue-certificate-input.interface.js';
import { LoyaltyAccountChange } from './interfaces/loyalty-account-change.interface.js';
import { LoyaltyAccountWithLocations } from './interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyEntryMeta } from './interfaces/loyalty-entry-meta.interface.js';
import { RedeemCertificateInput } from './interfaces/redeem-certificate-input.interface.js';
import { RedeemCertificateResult } from './interfaces/redeem-certificate-result.interface.js';
import { RefundToCertificateInput } from './interfaces/refund-to-certificate-input.interface.js';
import { ReverseRedeemInput } from './interfaces/reverse-redeem-input.interface.js';
import { VoidLoyaltyAccountInput } from './interfaces/void-loyalty-account-input.interface.js';
import { VoidSaleAccountsInput } from './interfaces/void-sale-accounts-input.interface.js';
import {
  certificatePublicUrl,
  formatCertificateCode,
  formatCertificateSerial,
  normalizeCertificateCode,
} from './rules/certificate-code.rules.js';
import {
  certificateRedeemIneligibility,
  certificateUnusableReason,
  isValidAtLocation,
} from './rules/certificate-eligibility.rules.js';
import {
  certificateEntryDate,
  certificateToday,
  isAccountExpiringSoon,
} from './rules/certificate-validity.rules.js';
import { CertificateColumns } from './interfaces/certificate-columns.interface.js';
import { certificateColumns } from './rules/certificate-columns.rules.js';
import { SoldCertificate } from './interfaces/sold-certificate.interface.js';
import { CertificateOrderReadsService } from './services/certificate-order-reads.service.js';
import { CertificateTemplatesService } from './services/certificate-templates.service.js';
import { AbonementTemplatesService } from './services/abonement-templates.service.js';
import { AbonementCoverageService } from './services/abonement-coverage.service.js';
import { AbonementsForOptions } from './interfaces/abonements-for-options.interface.js';
import { AbonementReserve } from './interfaces/abonement-reserve.interface.js';
import { AbonementReserveQuery } from './services/abonement-reserve.query.js';
import { PricingAbonementEntry } from '../pricing/engine/interfaces/pricing-abonement-entry.interface.js';
import { SoldAbonement } from './interfaces/sold-abonement.interface.js';
import { AbonementSaleTerms } from './interfaces/abonement-sale-terms.interface.js';
import { LoyaltyAccountsService } from './services/loyalty-accounts.service.js';
import { LoyaltyAnalyticsService } from './services/loyalty-analytics.service.js';
import { LoyaltyPublicService } from './services/loyalty-public.service.js';
import { LoyaltyLedgerService } from './services/loyalty-ledger.service.js';

type Tx = Prisma.TransactionClient;

/**
 * Public API of the loyalty domain (docs/loyalty-stage1-api.md). Journal writes run inside
 * the caller's transaction and lock the accounts they change; a caller changing several
 * accounts calls `lockAccounts` with all of them first.
 */
@Injectable()
export class LoyaltyFacade {
  private readonly frontendDomain: string;

  constructor(
    private readonly ledger: LoyaltyLedgerService,
    private readonly accounts: LoyaltyAccountsService,
    private readonly templates: CertificateTemplatesService,
    private readonly publicReads: LoyaltyPublicService,
    private readonly analytics: LoyaltyAnalyticsService,
    private readonly orderReads: CertificateOrderReadsService,
    private readonly abonementTemplates: AbonementTemplatesService,
    config: ConfigService,
    private readonly abonementCoverage: AbonementCoverageService,
    private readonly abonementReserveQuery: AbonementReserveQuery,
  ) {
    this.frontendDomain = config.get<IFrontendConfig>('frontend')!.domain;
  }

  // ─── Journal writes (caller's transaction) ─────────────────────────────────

  /** Locks accounts with SELECT ... FOR UPDATE in id order; missing ids are absent. */
  lockAccounts(
    tx: Tx,
    accountIds: readonly string[],
  ): Promise<Map<string, LoyaltyAccountWithLocations>> {
    return this.ledger.lockAccounts(tx, accountIds);
  }

  /** ACTIVE certificate of a confirmed CERTIFICATE line: code, serial number, link, ISSUE. */
  issueCertificate(
    tx: Tx,
    input: IssueCertificateInput,
  ): Promise<LoyaltyAccountWithLocations> {
    return this.ledger.issueCertificate(tx, input);
  }

  /** REDEEM of a CERTIFICATE payment record; links a certificate without a client to the order client. */
  redeem(
    tx: Tx,
    input: RedeemCertificateInput,
  ): Promise<RedeemCertificateResult> {
    return this.ledger.redeem(tx, input);
  }

  /** REDEEM_REVERSAL of a voided CERTIFICATE record (replacement, void, undo). */
  reverseRedeem(
    tx: Tx,
    input: ReverseRedeemInput,
  ): Promise<LoyaltyAccountWithLocations> {
    return this.ledger.reverseRedeem(tx, input);
  }

  /** REFUND of order money to the certificate. */
  refund(
    tx: Tx,
    input: RefundToCertificateInput,
  ): Promise<LoyaltyAccountWithLocations> {
    return this.ledger.refund(tx, input);
  }

  /**
   * Voids the untouched certificates and abonements of a voided sale; 409
   * CERTIFICATE_ALREADY_USED or ABONEMENT_ALREADY_USED `{ accountIds }` otherwise.
   */
  voidForSale(
    tx: Tx,
    input: VoidSaleAccountsInput,
  ): Promise<LoyaltyAccountWithLocations[]> {
    return this.ledger.voidForSale(tx, input);
  }

  /**
   * Manual void of a certificate or «Вернуть» of an abonement: VOID of what is left, the refund on
   * the last line; an already VOIDED account is returned unchanged.
   */
  voidAccount(
    tx: Tx,
    input: VoidLoyaltyAccountInput,
  ): Promise<LoyaltyAccountChange> {
    return this.ledger.voidAccount(tx, input);
  }

  /**
   * Expiry of an ACTIVE account (EXPIRE, or USED without a line at balance 0). An abonement
   * keeps the visits held by bookings (`reserved` by counter id) and stays ACTIVE while any are.
   */
  expire(
    tx: Tx,
    accountId: string,
    meta: LoyaltyEntryMeta,
    reserved?: ReadonlyMap<string, number>,
  ): Promise<LoyaltyAccountChange> {
    return this.ledger.expire(tx, accountId, meta, reserved);
  }

  /** Later last day; an EXPIRED account gets its burnt balance (an abonement: visits) back. */
  extend(
    tx: Tx,
    input: ExtendAccountInput,
  ): Promise<LoyaltyAccountWithLocations> {
    return this.ledger.extend(tx, input);
  }

  /** Manual client link or unlink of a certificate, transfer of an abonement (CLIENT_LINKED with the reason). */
  changeClient(
    tx: Tx,
    input: ChangeAccountClientInput,
  ): Promise<LoyaltyAccountChange> {
    return this.ledger.changeClient(tx, input);
  }

  // ─── Abonement journal writes (caller's transaction) ───────────────────────

  /** ACTIVE abonement of a confirmed ABONEMENT line: number, counters, ISSUE, CLIENT_LINKED, START with ON_SALE. */
  issueAbonement(
    tx: Tx,
    input: IssueAbonementInput,
  ): Promise<LoyaltyAccountWithLocations> {
    return this.ledger.issueAbonement(tx, input);
  }

  /** START of a term that has not started (the start deadline passed). */
  startAbonement(
    tx: Tx,
    input: StartAbonementInput,
  ): Promise<LoyaltyAccountChange> {
    return this.ledger.startAbonement(tx, input);
  }

  /** VISIT of a booking item; the first visit of ON_FIRST_VISIT starts the term. */
  recordAbonementVisit(
    tx: Tx,
    input: AbonementVisitInput,
  ): Promise<AbonementVisitResult> {
    return this.ledger.recordVisit(tx, input);
  }

  /** VISIT_REVERSAL of a booking item with the money its visit took; nothing without a net VISIT. */
  reverseAbonementVisit(
    tx: Tx,
    input: AbonementVisitReversalInput,
  ): Promise<LoyaltyAccountChange> {
    return this.ledger.reverseVisit(tx, input);
  }

  /** WRITE_OFF by hand; 409 ABONEMENT_NOT_ENOUGH_VISITS `{ free }`. */
  writeOffAbonementVisits(
    tx: Tx,
    input: AbonementWriteOffInput,
  ): Promise<LoyaltyAccountWithLocations> {
    return this.ledger.writeOff(tx, input);
  }

  /** A manual write-off with this request key was already written to the abonement. */
  abonementWriteOffDone(
    tx: Tx,
    accountId: string,
    idempotencyKey: string,
  ): Promise<boolean> {
    return this.ledger.writeOffDone(tx, accountId, idempotencyKey);
  }

  /** A freeze: checks, the freeze row, FREEZE moving the last day later. */
  freezeAbonement(
    tx: Tx,
    input: FreezeAbonementInput,
  ): Promise<AbonementFreezeResult> {
    return this.ledger.freeze(tx, input);
  }

  /** Early end (or cancel) of a freeze: the last day moves back by the days not used. */
  endAbonementFreeze(
    tx: Tx,
    input: EndAbonementFreezeInput,
  ): Promise<AbonementFreezeResult> {
    return this.ledger.endFreeze(tx, input);
  }

  // ─── Notifications ─────────────────────────────────────────────────────────

  /** The certificate with its client for a notice; null when there is none. */
  certificateForNotice(
    accountId: string,
    tx?: Tx,
  ): Promise<CertificateNoticeRow | null> {
    return this.accounts.findCertificateForNotice(accountId, tx);
  }

  /** The client was told the account ends on `validUntil`; the caller holds the account lock. */
  markExpiringNotice(
    tx: Tx,
    accountId: string,
    validUntil: Date,
  ): Promise<void> {
    return this.ledger.markExpiringNotice(tx, accountId, validUntil);
  }

  // ─── Templates ─────────────────────────────────────────────────────────────

  /**
   * A template sold at a location, with the amount: 404, 409 CERTIFICATE_TEMPLATE_NOT_ON_SALE
   * `{ templateId }`, 400 VALIDATION_ERROR `amount` (RANGE out of bounds or missing).
   */
  resolveTemplateForSale(
    locationId: string,
    templateId: string,
    amount: string | null | undefined,
    tx?: Tx,
  ): Promise<CertificateSaleTerms> {
    return this.templates.resolveForSale(locationId, templateId, amount, tx);
  }

  /**
   * The abonement template a location sells, as the terms its abonement copies (counters with
   * visit prices at this location). 404 for another brand, 409 ABONEMENT_TEMPLATE_NOT_ON_SALE.
   */
  resolveAbonementTemplateForSale(
    locationId: string,
    templateId: string,
    tx?: Tx,
  ): Promise<AbonementSaleTerms> {
    return this.abonementTemplates.resolveForSale(locationId, templateId, tx);
  }

  /**
   * Call in the transaction that deletes a price level, before the delete: abonement templates
   * with it get the default level of its location, so sold abonements keep its masters.
   */
  replaceDeletedAbonementLevel(
    tx: Tx,
    priceLevelId: string,
    defaultLevelId: string,
  ): Promise<void> {
    return this.abonementTemplates.replaceDeletedLevel(
      tx,
      priceLevelId,
      defaultLevelId,
    );
  }

  // ─── Reads ─────────────────────────────────────────────────────────────────

  /**
   * ACTIVE abonements of the client with the services and levels they cover and the free
   * visits of each counter, for the price engine (docs/loyalty-stage3-api.md, section 5). One
   * query; `excludeBookingId` - the booking priced again holds none of the reserve.
   */
  abonementsFor(
    brandId: string,
    clientId: string,
    options: AbonementsForOptions = {},
  ): Promise<PricingAbonementEntry[]> {
    return this.abonementCoverage.abonementsFor(brandId, clientId, options);
  }

  /**
   * Visits of these abonements held by bookings (docs/loyalty-stage3-api.md, section 5,
   * «Резерв»): the same reserve pricing, the cabinet and online booking read.
   */
  abonementReserve(
    accountIds: readonly string[],
    options: AbonementsForOptions = {},
  ): Promise<AbonementReserve> {
    return this.abonementReserveQuery.reserve(accountIds, options);
  }

  /**
   * Locks abonement accounts (FOR UPDATE, id order) in a booking write, before their reserve
   * is read again with `abonementsFor`. The lock of `lockAccounts` without reading the rows.
   */
  async lockAbonementAccounts(tx: Tx, accountIds: readonly string[]): Promise<void> {
    await this.ledger.lockAccountRows(tx, accountIds);
  }

  findAccount(
    accountId: string,
    tx?: Tx,
  ): Promise<LoyaltyAccountWithLocations | null> {
    return this.accounts.findById(accountId, tx);
  }

  /** A certificate of the brand by an entered code; null when not found or malformed. */
  findCertificateByCode(
    brandId: string,
    code: string,
    tx?: Tx,
  ): Promise<LoyaltyAccountWithLocations | null> {
    return this.accounts.findByCode(brandId, code, tx);
  }

  findByPublicToken(
    token: string,
  ): Promise<LoyaltyAccountWithLocations | null> {
    return this.accounts.findByPublicToken(token);
  }

  /** Displayed codes (K7M-4QX2) of certificate accounts by id, for payment parts. */
  certificateCodes(
    accountIds: readonly string[],
  ): Promise<Map<string, string>> {
    return this.orderReads.codes(accountIds);
  }

  /** Certificates sold by CERTIFICATE order lines, by order item id. */
  soldCertificates(
    orderItemIds: readonly string[],
  ): Promise<Map<string, SoldCertificate>> {
    return this.orderReads.soldByOrderItems(orderItemIds);
  }

  /** Abonements sold by ABONEMENT order lines, by order item id. */
  soldAbonements(
    orderItemIds: readonly string[],
  ): Promise<Map<string, SoldAbonement>> {
    return this.orderReads.abonementsByOrderItems(orderItemIds);
  }

  /** Money given back per sold certificate or abonement line, by order item id. */
  refundedByOrderItems(
    orderItemIds: readonly string[],
    tx?: Tx,
  ): Promise<Map<string, Prisma.Decimal>> {
    return this.orderReads.refundedByOrderItems(orderItemIds, tx);
  }

  // ─── Online booking ────────────────────────────────────────────────────────

  /** A typed code at a location of its brand: the certificate and its status; 404 CERTIFICATE_NOT_FOUND. */
  checkPublicCode(
    locationId: string,
    code: string,
  ): Promise<PublicCertificateCheck> {
    return this.publicReads.check(locationId, code);
  }

  /**
   * The code to store on a booking of the location: normalized, of an ACTIVE certificate valid
   * there. 409 CERTIFICATE_NOT_USABLE `{ status }` otherwise.
   */
  assertCodeForBooking(
    locationId: string,
    code: string,
    tx?: Tx,
  ): Promise<string> {
    return this.publicReads.assertUsableForBooking(locationId, code, tx);
  }

  /** ACTIVE certificates linked to a client, valid at the location, soonest expiry first. */
  findUsableForClient(
    brandId: string,
    clientId: string,
    locationId: string,
  ): Promise<LoyaltyAccountWithLocations[]> {
    return this.publicReads.usableForClient(brandId, clientId, locationId);
  }

  // ─── Analytics ─────────────────────────────────────────────────────────────

  /** Balance and movement of the certificates sold at the location (docs/loyalty-stage1-api.md, section 10). */
  certificateMovement(
    range: CertificateLedgerRange,
  ): Promise<CertificateMovement> {
    return this.analytics.movement(range);
  }

  /** Paid by certificates at the location in the period, whoever sold them. */
  certificateRedeemedHere(
    range: CertificateLedgerRange,
  ): Promise<CertificateRedeemedHere> {
    return this.analytics.redeemedHere(range);
  }

  /** Balance and movement of the abonements sold at the location, in money (docs/loyalty-stage3-api.md, section 10). */
  abonementMovement(
    range: CertificateLedgerRange,
  ): Promise<CertificateMovement> {
    return this.analytics.abonementMovement(range);
  }

  /** Visits taken from abonements at the location in the period, any abonement. */
  abonementRedeemedHere(
    range: CertificateLedgerRange,
  ): Promise<AbonementRedeemedHere> {
    return this.analytics.abonementRedeemedHere(range);
  }

  /**
   * Loyalty adjustment of the dashboard revenue: certificate and abonement sales - certificate
   * redemptions - money paid back at a void.
   */
  loyaltyRevenue(range: CertificateLedgerRange): Promise<Prisma.Decimal> {
    return this.analytics.revenue(range);
  }

  /** The same adjustment per bucket of the revenue series. */
  loyaltyRevenueSeries(
    range: CertificateRevenueSeriesRange,
  ): Promise<CertificateRevenueSeriesRow[]> {
    return this.analytics.revenueSeries(range);
  }

  // ─── Rules ─────────────────────────────────────────────────────────────────

  /**
   * Checks of one certificate in a payment, in the contract order: NOT_FOUND (404), VOIDED,
   * EXPIRED, WRONG_LOCATION, BALANCE_EXCEEDED (409). Null when it may pay. The scope check
   * (CERTIFICATE_SCOPE_EXCEEDED) needs the order and is the caller's.
   */
  redeemIneligibility(
    account: LoyaltyAccountWithLocations | null,
    check: CertificateRedeemCheck,
  ): CertificateIneligibility | null {
    return certificateRedeemIneligibility(account, check);
  }

  /** Throws the first failed check of `redeemIneligibility` with its responseValue. */
  assertCanRedeem(
    account: LoyaltyAccountWithLocations | null,
    check: CertificateRedeemCheck,
  ): asserts account is LoyaltyAccountWithLocations {
    const problem = certificateRedeemIneligibility(account, check);
    if (problem)
      throw new AppException(
        problem.error,
        problem.status,
        problem.responseValue,
      );
  }

  /** Lookup reason at the location now (WRONG_SCOPE is the caller's); null when usable. */
  unusableReason(
    account: LoyaltyAccountWithLocations,
    locationId: string,
    now: Date,
  ): CertificateUnusableReason | null {
    return certificateUnusableReason(
      account,
      locationId,
      certificateToday(now, account.timezone),
    );
  }

  isValidAtLocation(
    account: LoyaltyAccountWithLocations,
    locationId: string,
  ): boolean {
    return isValidAtLocation(account, locationId);
  }

  /** «Истекает»: ACTIVE and at most 14 days left in the account zone. */
  isExpiringSoon(
    account: Pick<
      LoyaltyAccountWithLocations,
      'status' | 'validUntil' | 'timezone'
    >,
    now: Date,
  ): boolean {
    return isAccountExpiringSoon(account, now);
  }

  /** Day "YYYY-MM-DD" of a moment in the account zone (payment day, today). */
  accountDay(account: { timezone: string }, at: Date): string {
    return certificateToday(at, account.timezone);
  }

  /**
   * Day of a payment with the certificate in its zone, for the validity check: the payment
   * day, or the sale day when the payment is dated before the sale (its REDEEM is dated at the
   * sale, see `certificateEntryDate`).
   */
  redeemDay(
    account: { timezone: string; issuedAt: Date },
    occurredAt: Date,
  ): string {
    return certificateToday(
      certificateEntryDate(account, occurredAt),
      account.timezone,
    );
  }

  /** The certificate columns (last day, scope, terms) of a certificate account, not null. */
  certificateColumns(account: LoyaltyAccountWithLocations): CertificateColumns {
    return certificateColumns(account);
  }

  /** Stored form of an entered code, or null when it cannot be a code. */
  normalizeCode(input: string): string | null {
    return normalizeCertificateCode(input);
  }

  /** K7M-4QX2. */
  formatCode(code: string): string {
    return formatCertificateCode(code);
  }

  /** № 000124. */
  formatSerial(serialNumber: number): string {
    return formatCertificateSerial(serialNumber);
  }

  /** <frontend>/c/<publicToken>. */
  publicUrl(publicToken: string): string {
    return certificatePublicUrl(this.frontendDomain, publicToken);
  }
}
