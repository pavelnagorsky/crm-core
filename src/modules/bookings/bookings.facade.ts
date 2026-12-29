import { Injectable } from '@nestjs/common';
import { Booking, CancelledBy, GroupSession, Prisma } from '@prisma/client';
import { PaginatedResult } from '../../shared/interfaces/paginated-result.interface.js';
import { AuditActor } from '../audit/interfaces/audit-actor.interface.js';
import { LocationService } from '../location/services/location.service.js';
import { BookingSearchRequestDto } from './dto/booking-search-request.dto.js';
import { BookingExportRequestDto } from './export/dto/booking-export-request.dto.js';
import { BookingSetup } from './interfaces/booking-setup.interface.js';
import { PendingBookingRequests } from './interfaces/pending-booking-requests.interface.js';
import { CancelBookingDto } from './dto/cancel-booking.dto.js';
import { UpdateBookingDto } from './dto/update-booking.dto.js';
import { UpdateBookingStatusDto } from './dto/update-booking-status.dto.js';
import { BookingStatus } from './enums/booking-status.enum.js';
import { BookingWithItems } from './interfaces/booking-with-items.interface.js';
import { SessionAttendance } from './interfaces/session-attendance.interface.js';
import { SessionSeats } from './interfaces/session-seats.interface.js';
import { SessionSeatsReader } from './services/read/session-seats.service.js';
import { BookingMutationService } from './services/write/booking-mutation.service.js';
import { BookingLifecycleService } from './services/write/booking-lifecycle.service.js';
import { BookingReadService } from './services/read/booking-read.service.js';
import { BookingSetupService } from './services/setup/booking-setup.service.js';
import { PayBookingDto } from './dto/pay-booking.dto.js';
import { VisitPaymentResult } from './interfaces/visit-payment-result.interface.js';
import { BookingPaymentService } from './services/write/booking-payment.service.js';
import { BookingPriceRuleStatsService } from './services/read/booking-price-rule-stats.service.js';
import { PriceRuleStats } from '../pricing/interfaces/price-rule-stats.interface.js';
import { PromotionMatchItem } from '../pricing/interfaces/promotion-match-item.interface.js';
import { PromotionNotReturnedRow } from '../pricing/interfaces/promotion-not-returned-row.interface.js';
import { PromotionPeriodTotals } from '../pricing/interfaces/promotion-period-totals.interface.js';
import { PromotionReport } from '../pricing/interfaces/promotion-report.interface.js';
import { BookingPromotionReportService } from './services/read/booking-promotion-report.service.js';
import { BookingPriceAnalyticsService } from './services/read/booking-price-analytics.service.js';
import { PriceAnalyticsItem } from '../pricing/interfaces/price-analytics-item.interface.js';
import { PriceAnalyticsQuery } from '../pricing/interfaces/price-analytics-query.interface.js';

import { BookingStaffingPreviewService } from './services/booking-staffing-preview.service.js';
import { StaffingPreview } from './interfaces/staffing-preview.interface.js';
import { StaffingPreviewRequest } from './interfaces/staffing-preview-request.interface.js';
import { AbonementReleasePreviewItem } from './interfaces/abonement-release-preview-item.interface.js';
import { AbonementReleaseRange } from './interfaces/abonement-release-range.interface.js';
import { BookingAbonementReleaseService } from './services/write/booking-abonement-release.service.js';
import { BookingAbonementReadService } from './services/read/booking-abonement-read.service.js';
import { BookingAbonementItems } from './interfaces/booking-abonement-items.interface.js';
import { BookingChangeDraftService } from './services/write/booking-change-draft.service.js';
import { BookingSummaryRequestDto } from './dto/booking-summary-request.dto.js';
import { BookingSummary } from './interfaces/booking-summary.interface.js';
import { BookingSummaryReadService } from './services/read/booking-summary-read.service.js';
import { BookingPricingRequestDto } from './dto/booking-pricing-request.dto.js';
import { BookingPricingAccess } from './interfaces/booking-pricing-access.interface.js';
import { BookingPricingResult } from './interfaces/booking-pricing-result.interface.js';
import { BookingRescheduleService } from './services/write/booking-reschedule.service.js';
import { BookingSelectionService } from './services/booking-selection.service.js';

@Injectable()
export class BookingsFacade {
  constructor(
    private readonly read: BookingReadService,
    private readonly setup: BookingSetupService,
    private readonly mutation: BookingMutationService,
    private readonly lifecycle: BookingLifecycleService,
    private readonly locations: LocationService,
    private readonly payment: BookingPaymentService,
    private readonly priceRuleStats: BookingPriceRuleStatsService,
    private readonly promotionReports: BookingPromotionReportService,
    private readonly staffingPreview: BookingStaffingPreviewService,
    private readonly priceAnalytics: BookingPriceAnalyticsService,
    private readonly abonementRelease: BookingAbonementReleaseService,
    private readonly drafts: BookingChangeDraftService,
    private readonly abonementReads: BookingAbonementReadService,
    private readonly summaries: BookingSummaryReadService,
    private readonly selection: BookingSelectionService,
    private readonly reschedule: BookingRescheduleService,
    private readonly seats: SessionSeatsReader,
  ) {}

  /** Seats of classes by session id, those held for the waitlist told apart. */
  sessionSeats(
    sessions: readonly GroupSession[],
    now: Date,
  ): Promise<Map<string, SessionSeats>> {
    return this.seats.read(sessions, undefined, now);
  }

  /** Totals of the bookings list for its filters, as GET bookings/summary. */
  daySummary(
    locationId: string,
    dto: BookingSummaryRequestDto,
    participantStaffId?: string,
  ): Promise<BookingSummary> {
    return this.summaries.summary(locationId, dto, participantStaffId);
  }

  /** The price preview of POST public/locations/:id/pricing. */
  previewPrice(
    locationId: string,
    dto: BookingPricingRequestDto,
    access: BookingPricingAccess,
  ): Promise<BookingPricingResult> {
    return this.selection.price(locationId, dto, access);
  }

  /** The booking (deleted ones too) with its items on abonements, for the abonement visit sync; null when gone. */
  findAbonementItems(
    bookingId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<BookingAbonementItems | null> {
    return this.abonementReads.findWithItems(bookingId, tx);
  }

  /** List prices of booking items by item id; an item that is gone is missing. */
  itemListPrices(
    itemIds: readonly string[],
  ): Promise<Map<string, Prisma.Decimal>> {
    return this.abonementReads.itemListPrices(itemIds);
  }

  /**
   * The booking as PUT bookings/:id (a move included) would leave it, in memory; nothing is
   * written. Fails as the edit would on a bad request.
   */
  draftUpdate(
    old: BookingWithItems,
    dto: UpdateBookingDto,
  ): Promise<BookingWithItems> {
    return this.drafts.update(old, dto);
  }

  /** Everyone PUT bookings/:id would accept as `staffId` of the visit, by name. */
  moveTargets(
    booking: BookingWithItems,
  ): Promise<{ id: string; name: string }[]> {
    return this.reschedule.moveTargets(booking);
  }

  /** The booking as PATCH bookings/:id/status would leave it, in memory. */
  draftStatus(old: BookingWithItems, status: BookingStatus): BookingWithItems {
    return this.drafts.status(old, status);
  }

  /** The booking as POST bookings/:id/cancel would leave it, in memory. */
  draftCancel(old: BookingWithItems): BookingWithItems {
    return this.drafts.cancel(old);
  }

  /** The booking as DELETE bookings/:id would leave it, in memory. */
  draftDelete(old: BookingWithItems): BookingWithItems {
    return this.drafts.delete(old);
  }

  /**
   * PENDING and CONFIRMED bookings from today (location zone) in [from, to] that go by the
   * abonement, read only. An operation that stops covering them lists them from here, in its
   * own transaction; bookings take them off the abonement when its event arrives
   * (`BookingAbonementReleaseSubscriber`).
   */
  previewAbonementRelease(
    accountId: string,
    range: AbonementReleaseRange,
    tx?: Prisma.TransactionClient,
  ): Promise<AbonementReleasePreviewItem[]> {
    return this.abonementRelease.preview(accountId, range, tx);
  }

  async getBookingSetup(
    locationId: string,
    options?: { listPrices?: boolean },
  ): Promise<BookingSetup> {
    return this.setup.getBookingSetup(locationId, options);
  }

  pendingRequests(
    locationId: string,
    dayStart: Date,
    now: Date,
  ): Promise<PendingBookingRequests> {
    return this.read.pendingRequests(locationId, dayStart, now);
  }

  /**
   * What each rule did to visits of the last 30 days (surcharge or discount, distinct
   * bookings; promotions also revenue, new clients and all-time usage), cancelled bookings
   * left out. Rules with nothing to show are absent from the map.
   */
  getPriceRuleStats(
    locationId: string,
    ruleIds: readonly string[],
    now = new Date(),
  ): Promise<Map<string, PriceRuleStats>> {
    return this.priceRuleStats.ruleStats(locationId, ruleIds, now);
  }

  /** Results of one promotion over visits since the given date (null: all time) up to now. */
  getPromotionReport(
    locationId: string,
    ruleId: string,
    since: Date | null,
    now = new Date(),
  ): Promise<PromotionReport> {
    return this.promotionReports.report(locationId, ruleId, since, now);
  }

  /** Clients who did not book again after a promotion visit, for the export. */
  getPromotionNotReturned(
    locationId: string,
    ruleId: string,
    now = new Date(),
  ): Promise<PromotionNotReturnedRow[]> {
    return this.promotionReports.notReturnedRows(locationId, ruleId, now);
  }

  /** All promotions of the location over visits in [from, to]. */
  getPromotionTotals(
    locationId: string,
    from: Date,
    to: Date,
  ): Promise<PromotionPeriodTotals> {
    return this.promotionReports.periodTotals(locationId, from, to);
  }

  /** Items of live bookings with a visit start in [from, to], for a promotion preview. */
  getPromotionMatchItems(
    locationId: string,
    from: Date,
    to: Date,
  ): Promise<PromotionMatchItem[]> {
    return this.promotionReports.matchItems(locationId, from, to);
  }

  async update(
    booking: BookingWithItems,
    actor: AuditActor,
    dto: UpdateBookingDto,
    canReplacePayment = false,
    canAdjustStock = false,
  ): Promise<BookingWithItems> {
    return this.mutation.update(
      booking,
      actor,
      dto,
      canReplacePayment,
      canAdjustStock,
    );
  }

  /** Pays the visit: completes a started one, confirms products, records the payment. */
  pay(
    booking: BookingWithItems,
    dto: PayBookingDto,
    actor: AuditActor,
    canReplacePayment: boolean,
    participantStaffId?: string,
    canAdjustStock = false,
  ): Promise<VisitPaymentResult> {
    return this.payment.pay(
      booking,
      dto,
      actor,
      canReplacePayment,
      participantStaffId,
      canAdjustStock,
    );
  }

  async findById(bookingId: string): Promise<BookingWithItems> {
    return this.read.findById(bookingId);
  }

  /** The visit as it is now, a deleted one too, in the caller's transaction; null when unknown. */
  findIncludingDeleted(
    tx: Prisma.TransactionClient,
    bookingId: string,
  ): Promise<BookingWithItems | null> {
    return this.read.findIncludingDeleted(tx, bookingId);
  }

  /** Completed bookings of a group session: who came. */
  sessionAttendance(
    tx: Prisma.TransactionClient,
    sessionId: string,
  ): Promise<SessionAttendance[]> {
    return this.read.sessionAttendance(tx, sessionId);
  }

  versionOf(bookingId: string): Promise<number> {
    return this.read.versionOf(bookingId);
  }

  async findByIdInLocation(
    locationId: string,
    bookingId: string,
  ): Promise<BookingWithItems> {
    return this.read.findByIdInLocation(locationId, bookingId);
  }

  async search(
    locationId: string,
    dto: BookingSearchRequestDto,
    participantStaffId?: string,
    narrowSearch = false,
  ): Promise<PaginatedResult<BookingWithItems>> {
    return this.read.search(
      locationId,
      dto,
      participantStaffId,
      await this.dayFilterTimezone(locationId, dto),
      narrowSearch,
    );
  }

  /** See BookingReadService.exportPage. */
  async exportPage(
    locationId: string,
    filter: BookingExportRequestDto,
    after: BookingWithItems | null,
    take: number,
  ): Promise<BookingWithItems[]> {
    return this.read.exportPage(
      locationId,
      filter,
      await this.dayFilterTimezone(locationId, filter),
      after,
      take,
    );
  }

  /** PATCH bookings/:id/status: the same status again changes nothing. */
  updateStatus(
    booking: BookingWithItems,
    actor: AuditActor,
    dto: UpdateBookingStatusDto,
  ): Promise<BookingWithItems> {
    return this.lifecycle.updateStatus(booking, actor, dto);
  }

  async cancel(
    booking: BookingWithItems,
    actor: AuditActor,
    cancelledBy: CancelledBy,
    dto: CancelBookingDto,
  ): Promise<Booking> {
    return this.lifecycle.cancel(booking, actor, cancelledBy, dto);
  }

  async delete(
    booking: BookingWithItems,
    actor: AuditActor,
    payrollNote: string | null = null,
  ): Promise<void> {
    return this.lifecycle.delete(booking, actor, payrollNote);
  }

  async getStatusCounts(
    locationId: string,
    participantStaffId?: string,
  ): Promise<{ status: BookingStatus; count: number }[]> {
    return this.read.getStatusCounts(locationId, participantStaffId);
  }

  /**
   * Who can take a visit at a local start and who the "any staff" rule gives (cabinet price
   * check): the same read and ranking booking creation uses.
   */
  previewStaffing(
    locationId: string,
    request: StaffingPreviewRequest,
  ): Promise<StaffingPreview> {
    return this.staffingPreview.preview(locationId, request);
  }

  private async dayFilterTimezone(
    locationId: string,
    dto: Pick<
      BookingSearchRequestDto,
      'startDateFrom' | 'startDateTo' | 'createdDateFrom' | 'createdDateTo'
    >,
  ): Promise<string | undefined> {
    if (
      !dto.startDateFrom &&
      !dto.startDateTo &&
      !dto.createdDateFrom &&
      !dto.createdDateTo
    )
      return undefined;
    return (await this.locations.getLocale(locationId)).timezone;
  }

  /**
   * Booking services of the discounts and surcharges report: CONFIRMED and COMPLETED visits
   * started in [from, to) and not later than now, split into regular price, surcharges,
   * discounts and what was received.
   */
  getPriceAnalyticsItems(
    locationId: string,
    query: PriceAnalyticsQuery,
  ): Promise<PriceAnalyticsItem[]> {
    return this.priceAnalytics.items(locationId, query);
  }

  /** Whether the brand has ever had a visit, a deleted one too. */
  hasAny(brandId: string, tx: Prisma.TransactionClient): Promise<boolean> {
    return this.read.hasAny(brandId, tx);
  }

  /** Visits of the brand that took place or were completed once: the ones that may carry commissions. */
  idsOfHappened(brandId: string): Promise<string[]> {
    return this.read.idsOfHappened(brandId);
  }

  /** How many booking items the report loader would select (before the reasons are computed). */
  countPriceAnalyticsCandidates(
    locationId: string,
    query: PriceAnalyticsQuery,
  ): Promise<number> {
    return this.priceAnalytics.countCandidates(locationId, query);
  }
}
