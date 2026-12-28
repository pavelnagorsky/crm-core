import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { IFrontendConfig } from '../../config/interfaces/frontend-config.interface.js';
import { PricingAbonementEntry } from '../pricing/engine/interfaces/pricing-abonement-entry.interface.js';
import { CertificateNoticeRow } from './constants/certificate-notice.include.js';
import { CertificateUnusableReason } from './enums/certificate-unusable-reason.enum.js';
import { LoyaltyAccountType } from './enums/loyalty-account-type.enum.js';
import { AbonementCoverageState } from './interfaces/abonement-coverage-state.interface.js';
import { BonusAccountLevel } from './interfaces/bonus-account-level.interface.js';
import { BonusEligibleBase } from './interfaces/bonus-eligible-base.interface.js';
import { BonusLevelDiscount } from './interfaces/bonus-level-discount.interface.js';
import { BonusPaymentInfo } from './interfaces/bonus-payment-info.interface.js';
import { BonusPaymentTerms } from './interfaces/bonus-payment-terms.interface.js';
import { BonusShareLine } from './interfaces/bonus-share-line.interface.js';
import { SetBonusLevelInput } from './interfaces/set-bonus-level-input.interface.js';
import { LoyaltyRevenueByType } from './interfaces/loyalty-revenue-by-type.interface.js';
import { AbonementRedeemedHere } from './interfaces/abonement-redeemed-here.interface.js';
import { AbonementReserve } from './interfaces/abonement-reserve.interface.js';
import { AbonementSaleTerms } from './interfaces/abonement-sale-terms.interface.js';
import { AbonementsForOptions } from './interfaces/abonements-for-options.interface.js';
import { CertificateColumns } from './interfaces/certificate-columns.interface.js';
import { CertificateLedgerRange } from './interfaces/certificate-ledger-range.interface.js';
import { BonusMovementHere } from './interfaces/bonus-movement-here.interface.js';
import { CertificateMovement } from './interfaces/certificate-movement.interface.js';
import { CertificateRedeemedHere } from './interfaces/certificate-redeemed-here.interface.js';
import { CertificateRevenueSeriesRange } from './interfaces/certificate-revenue-series-range.interface.js';
import { CertificateRevenueSeriesRow } from './interfaces/certificate-revenue-series-row.interface.js';
import { CertificateSaleTerms } from './interfaces/certificate-sale-terms.interface.js';
import { IssueAbonementInput } from './interfaces/issue-abonement-input.interface.js';
import { IssueCertificateInput } from './interfaces/issue-certificate-input.interface.js';
import { LoyaltyAccountWithLocations } from './interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyExpiringCounts } from './interfaces/loyalty-expiring-counts.interface.js';
import { PublicCertificateCheck } from './interfaces/public-certificate-check.interface.js';
import { SoldAbonement } from './interfaces/sold-abonement.interface.js';
import { SoldCertificate } from './interfaces/sold-certificate.interface.js';
import { Sold } from './interfaces/sold.interface.js';
import { VoidSaleAccountsInput } from './interfaces/void-sale-accounts-input.interface.js';
import { LoyaltyLedgerFacade } from './loyalty-ledger.facade.js';
import {
  certificatePublicUrl,
  formatCertificateCode,
  formatCertificateSerial,
  normalizeCertificateCode,
} from './rules/certificate-code.rules.js';
import { certificateColumns } from './rules/certificate-columns.rules.js';
import {
  certificateUnusableReason,
  isValidAtLocation,
} from './rules/certificate-eligibility.rules.js';
import {
  certificateToday,
  isAccountExpiringSoon,
} from './rules/certificate-validity.rules.js';
import { soldAccount } from './rules/loyalty-sale.rules.js';
import { bonusBalance, bonusLineShares } from './rules/bonus-payment.rules.js';
import { AbonementCoverageService } from './services/abonement-coverage.service.js';
import { AbonementLedgerService } from './services/abonement-ledger.service.js';
import { AbonementReserveQuery } from './services/abonement-reserve.query.js';
import { AbonementTemplatesService } from './services/abonement-templates.service.js';
import { BonusAccountsService } from './services/bonus-accounts.service.js';
import { BonusTermsService } from './services/bonus-terms.service.js';
import { CertificateLedgerService } from './services/certificate-ledger.service.js';
import { CertificateOrderReadsService } from './services/certificate-order-reads.service.js';
import { CertificateTemplatesService } from './services/certificate-templates.service.js';
import { LoyaltyAccountsService } from './services/loyalty-accounts.service.js';
import { LoyaltyAnalyticsService } from './services/loyalty-analytics.service.js';
import { LoyaltyJournalService } from './services/loyalty-journal.service.js';
import { LoyaltyPublicService } from './services/loyalty-public.service.js';

type Tx = Prisma.TransactionClient;

/**
 * Public API of the loyalty domain for other modules (docs/loyalty-stage1-api.md): the sale of an
 * account, reads, templates and rules. Journal writes of payments and the cabinet go through
 * `LoyaltyLedgerFacade` and the type ledgers, exported apart.
 */
import { LoyaltySalesStats } from './interfaces/loyalty-sales-stats.interface.js';
import { LoyaltyWeekRow } from './interfaces/loyalty-week-row.interface.js';
import { LoyaltySalesReportService } from './services/loyalty-sales-report.service.js';

@Injectable()
export class LoyaltyFacade {
  private readonly frontendDomain: string;

  constructor(
    private readonly ledger: LoyaltyLedgerFacade,
    private readonly certificateLedger: CertificateLedgerService,
    private readonly abonementLedger: AbonementLedgerService,
    private readonly journal: LoyaltyJournalService,
    private readonly accounts: LoyaltyAccountsService,
    private readonly templates: CertificateTemplatesService,
    private readonly publicReads: LoyaltyPublicService,
    private readonly analytics: LoyaltyAnalyticsService,
    private readonly orderReads: CertificateOrderReadsService,
    private readonly abonementTemplates: AbonementTemplatesService,
    config: ConfigService,
    private readonly abonementCoverage: AbonementCoverageService,
    private readonly abonementReserveQuery: AbonementReserveQuery,
    private readonly salesReport: LoyaltySalesReportService,
    private readonly bonusAccounts: BonusAccountsService,
    private readonly bonusTerms: BonusTermsService,
  ) {
    this.frontendDomain = config.get<IFrontendConfig>('frontend')!.domain;
  }

  // ─── Sales (the order transaction) ─────────────────────────────────────────

  /** ACTIVE certificate of a confirmed CERTIFICATE line: code, serial number, link, ISSUE. */
  issueCertificate(tx: Tx, input: IssueCertificateInput): Promise<LoyaltyAccountWithLocations> {
    return this.certificateLedger.issue(tx, input);
  }

  /** ACTIVE abonement of a confirmed ABONEMENT line: number, counters, ISSUE, CLIENT_LINKED, START with ON_SALE. */
  issueAbonement(tx: Tx, input: IssueAbonementInput): Promise<LoyaltyAccountWithLocations> {
    return this.abonementLedger.issue(tx, input);
  }

  /**
   * Voids the untouched certificates and abonements of a voided sale; 409
   * CERTIFICATE_ALREADY_USED or ABONEMENT_ALREADY_USED `{ accountIds }` otherwise.
   */
  voidForSale(tx: Tx, input: VoidSaleAccountsInput): Promise<LoyaltyAccountWithLocations[]> {
    return this.ledger.voidForSale(tx, input);
  }

  // ─── Notifications ─────────────────────────────────────────────────────────

  /** The certificate with its client for a notice; null when there is none. */
  certificateForNotice(
    accountId: string,
    tx?: Tx,
  ): Promise<Sold<CertificateNoticeRow> | null> {
    return this.accounts.findCertificateForNotice(accountId, tx);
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
    await this.journal.lockAccountRows(tx, accountIds);
  }

  /**
   * Status, owner and freezes of an abonement as they are now: which future bookings it still
   * covers (docs/refactoring-plan.md, D10). Null for an unknown account or not an abonement.
   */
  async abonementCoverageState(tx: Tx, accountId: string): Promise<AbonementCoverageState | null> {
    const account = await this.accounts.findSoldById(accountId, tx);
    if (!account || account.type !== LoyaltyAccountType.ABONEMENT) return null;
    return {
      status: account.status,
      clientId: account.clientId,
      freezes: await this.abonementLedger.freezePeriods(tx, accountId),
    };
  }

  /** A certificate or an abonement by id (the sale columns set); null when there is none. */
  findAccount(
    accountId: string,
    tx?: Tx,
  ): Promise<Sold<LoyaltyAccountWithLocations> | null> {
    return this.accounts.findSoldById(accountId, tx);
  }

  /** A certificate of the brand by an entered code; null when not found or malformed. */
  findCertificateByCode(
    brandId: string,
    code: string,
    tx?: Tx,
  ): Promise<Sold<LoyaltyAccountWithLocations> | null> {
    return this.accounts.findByCode(brandId, code, tx);
  }

  /** The certificate of a public page link. */
  findByPublicToken(
    token: string,
  ): Promise<Sold<LoyaltyAccountWithLocations> | null> {
    return this.accounts.findByPublicToken(token);
  }

  /** Displayed codes (K7M-4QX2) of certificate accounts by id, for payment parts. */
  certificateCodes(
    accountIds: readonly string[],
    tx?: Tx,
  ): Promise<Map<string, string>> {
    return this.orderReads.codes(accountIds, tx);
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

  // ─── Bonus accounts (docs/loyalty-stage2-api.md) ───────────────────────────

  /** The bonus account of a client, created when missing, locked FOR UPDATE. */
  ensureBonusAccount(
    tx: Tx,
    brandId: string,
    clientId: string,
    currency: string,
  ): Promise<{ id: string }> {
    return this.bonusAccounts.ensure(tx, brandId, clientId, currency);
  }

  /** Level columns of the bonus accounts of these clients, by client id. */
  bonusLevelsOf(
    tx: Tx,
    brandId: string,
    clientIds: readonly string[],
  ): Promise<Map<string, BonusAccountLevel>> {
    return this.bonusAccounts.levelsOf(tx, brandId, clientIds);
  }

  /** Clients of the brand with a level above the first one. */
  leveledBonusAccounts(brandId: string): Promise<BonusAccountLevel[]> {
    return this.bonusAccounts.leveled(brandId);
  }

  /** Accounts on levels about to be deleted drop to the first level; returns them as they were. */
  clearBonusLevels(
    tx: Tx,
    levelIds: readonly string[],
  ): Promise<BonusAccountLevel[]> {
    return this.bonusAccounts.clearLevels(tx, levelIds);
  }

  /** Sets the level of a client, creating the bonus account; returns the level before. */
  setBonusLevel(tx: Tx, input: SetBonusLevelInput): Promise<BonusAccountLevel> {
    return this.bonusAccounts.setLevel(tx, input);
  }

  // ─── Bonus discount and payment (docs/loyalty-stage2-api.md, sections 5 and 6) ─

  /**
   * The discount of the client's level for pricing: the program is on, the level gives a
   * DISCOUNT with a percent above 0. Null otherwise.
   */
  levelDiscountFor(
    brandId: string,
    clientId: string,
    tx?: Tx,
  ): Promise<BonusLevelDiscount | null> {
    return this.bonusTerms.levelDiscountFor(brandId, clientId, tx);
  }

  /** Paying with bonuses in the brand; null - the program was never set up. */
  bonusPaymentTerms(brandId: string, tx?: Tx): Promise<BonusPaymentTerms | null> {
    return this.bonusTerms.terms(brandId, tx);
  }

  /** The bonus line of the payment window: balance, the most bonuses may pay, why not. */
  bonusPaymentInfo(
    brandId: string,
    clientId: string | null,
    base: BonusEligibleBase,
  ): Promise<BonusPaymentInfo> {
    return this.bonusTerms.paymentInfo(brandId, clientId, base);
  }

  /** Whole bonuses on the client's account; 0 without an account. */
  async bonusBalance(brandId: string, clientId: string, tx?: Tx): Promise<number> {
    return bonusBalance(await this.bonusTerms.account(brandId, clientId, tx));
  }

  /** The bonus part of a payment spread over the eligible lines in proportion to their price. */
  bonusLineShares(
    lines: readonly BonusShareLine[],
    bonus: Prisma.Decimal,
    terms: Pick<BonusPaymentTerms, 'spendScope'>,
  ): Map<string, Prisma.Decimal> {
    return bonusLineShares(lines, bonus, terms.spendScope);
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
    locationIds: readonly string[],
  ): Promise<Sold<LoyaltyAccountWithLocations>[]> {
    return this.publicReads.usableForClient(brandId, clientId, locationIds);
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

  /** Sold counts and sums, the popular nominal and template, the visits left (the loyalty tab of the analytics). */
  salesStats(range: CertificateLedgerRange): Promise<LoyaltySalesStats> {
    return this.salesReport.salesStats(range);
  }

  /** Sold and redeemed money per week of the zone. */
  weeklyMovement(
    range: CertificateLedgerRange,
    timezone: string,
  ): Promise<LoyaltyWeekRow[]> {
    return this.salesReport.weekly(range, timezone);
  }

  /** Visits taken from abonements at the location in the period, any abonement. */
  /** Bonuses earned for purchases of the location and paid with bonuses there, in the period. */
  async bonusMovementHere(range: CertificateLedgerRange): Promise<BonusMovementHere> {
    const [earned, spent] = await Promise.all([
      this.analytics.bonusEarnedHere(range),
      this.analytics.redeemedHere(range, undefined, LoyaltyAccountType.BONUS),
    ]);
    return { earned, spent: { amount: spent.amount.toNumber(), payments: spent.paymentsCount } };
  }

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

  /** The same adjustment with the certificate and abonement sales it is made of. */
  loyaltyRevenueByType(range: CertificateLedgerRange): Promise<LoyaltyRevenueByType> {
    return this.analytics.revenueByType(range);
  }

  expiringCounts(
    brandId: string,
    now = new Date(),
  ): Promise<LoyaltyExpiringCounts> {
    return this.analytics.expiringCounts(brandId, now);
  }

  /** The same adjustment per bucket of the revenue series. */
  loyaltyRevenueSeries(
    range: CertificateRevenueSeriesRange,
  ): Promise<CertificateRevenueSeriesRow[]> {
    return this.analytics.revenueSeries(range);
  }

  // ─── Rules ─────────────────────────────────────────────────────────────────

  /** Lookup reason at the location now (WRONG_SCOPE is the caller's); null when usable. */
  unusableReason(
    account: LoyaltyAccountWithLocations,
    locationId: string,
    now: Date,
  ): CertificateUnusableReason | null {
    return certificateUnusableReason(
      account,
      locationId,
      certificateToday(now, soldAccount(account).timezone),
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
    account: Pick<Sold<LoyaltyAccountWithLocations>, 'status' | 'validUntil' | 'timezone'>,
    now: Date,
  ): boolean {
    return isAccountExpiringSoon(account, now);
  }

  /** Day "YYYY-MM-DD" of a moment in the account zone (payment day, today). */
  accountDay(account: { timezone: string }, at: Date): string {
    return certificateToday(at, account.timezone);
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
