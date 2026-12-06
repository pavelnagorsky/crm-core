import { HttpStatus, Injectable } from '@nestjs/common';
import { BookingVisibility, Prisma } from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { ClientsService } from '../../../clients/services/clients.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { LoyaltyFacade } from '../../../loyalty/loyalty.facade.js';
import { OrdersFacade } from '../../../orders/orders.facade.js';
import { PromotionChannel } from '../../../pricing/engine/enums/promotion-channel.enum.js';
import { PromoCodeResult } from '../../../pricing/engine/interfaces/promo-code-result.interface.js';
import { PricingMode } from '../../../pricing/enums/pricing-mode.enum.js';
import { QuoteSubjectKind } from '../../../pricing/enums/quote-subject-kind.enum.js';
import { PricingFacade } from '../../../pricing/pricing.facade.js';
import { CreateBookingDto } from '../../dto/create-booking.dto.js';
import { ManualCreateBookingDto } from '../../dto/manual-create-booking.dto.js';
import { PublicCreateBookingDto } from '../../dto/public-create-booking.dto.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { BookingCreateInput } from '../../interfaces/booking-create-input.interface.js';
import { BookingClientDraft } from '../../interfaces/booking-client-draft.interface.js';
import { PreparedBookingCreate } from '../../interfaces/prepared-booking-create.interface.js';
import { ResolvedBookingItem } from '../../interfaces/resolved-booking-item.interface.js';
import { ScheduledBooking } from '../../interfaces/scheduled-booking.interface.js';
import {
  abonementChoices,
  discountChoices,
  expectedTotalOf,
  initialBookingStatus,
  promotionRuleIds,
  recountedServices,
  staffChanged,
} from '../../rules/booking-create-request.rules.js';
import { bookingClient } from '../../rules/resolved-booking-client.rules.js';
import { canHaveStatus } from '../../rules/booking-initial-status.rules.js';
import { isSelfBookingBlocked } from '../../rules/client-ban.rules.js';
import { completesOnPayment } from '../../rules/visit-payment-due.rules.js';
import { BookingAbonementService } from '../booking-abonement.service.js';
import { BookingPhoneGuardService } from '../booking-phone-guard.service.js';
import { BookingSchedulingService } from '../booking-scheduling.service.js';
import { BookingSelectionService } from '../booking-selection.service.js';

/**
 * Preparation of a new booking without a transaction and without locks (F4): the location,
 * the services, the staff, the prices and the client. Nothing is written here; the guards
 * re-check under the locks what may change meanwhile.
 */
@Injectable()
export class BookingCreatePreparation {
  constructor(
    private readonly clients: ClientsService,
    private readonly locations: LocationService,
    private readonly selection: BookingSelectionService,
    private readonly scheduling: BookingSchedulingService,
    private readonly phoneGuard: BookingPhoneGuardService,
    private readonly orders: OrdersFacade,
    private readonly pricing: PricingFacade,
    private readonly loyalty: LoyaltyFacade,
    private readonly abonements: BookingAbonementService,
  ) {}

  async prepare(
    locationId: string,
    input: BookingCreateInput,
  ): Promise<PreparedBookingCreate> {
    const { attribution, dto, paymentPlan } = input;
    const location = await this.locations.findById(locationId);
    if (!location)
      throw new AppException(
        ErrorCode.BOOKING_BUSINESS_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    const internal = input.actor !== null;
    const manual = internal ? (dto as ManualCreateBookingDto) : null;
    if (!internal && location.bookingVisibility === BookingVisibility.PRIVATE)
      throw new AppException(
        ErrorCode.BOOKING_NOT_AVAILABLE,
        HttpStatus.FORBIDDEN,
      );

    const startAt = TimeUtils.localToUtc(dto.startAt, location.timezone);
    const requestedStatus = manual?.status;
    if (requestedStatus && !canHaveStatus(requestedStatus, startAt, new Date()))
      throw new AppException(
        ErrorCode.BOOKING_STATUS_BEFORE_START,
        HttpStatus.BAD_REQUEST,
      );
    const anonymous = manual?.anonymous === true;
    const client = await this.clientDraft(location.brandId, dto, manual);
    // A banned guest is refused before anything is priced; the transaction checks it again.
    if (isSelfBookingBlocked(attribution.channel, client.known.bannedAt))
      throw new AppException(ErrorCode.CLIENT_BANNED, HttpStatus.FORBIDDEN);

    // The code the client names is checked before anything is priced or locked: a certificate
    // that cannot be used is the guest's to fix first. The price of the booking does not change.
    const certificateCode = dto.certificateCode?.trim()
      ? await this.loyalty.assertCodeForBooking(locationId, dto.certificateCode)
      : null;
    const selection = await this.selection.resolveForBooking(locationId, dto);
    const isCustomTime = manual?.isCustomTime === true;
    const customEndAt =
      isCustomTime && manual?.endAt
        ? TimeUtils.localToUtc(manual.endAt, location.timezone)
        : null;
    // Abonements are personal: staff see them, a guest only with a token of the booking phone.
    const withAbonements = internal
      ? !anonymous
      : await this.abonements.phoneTokenMatches(input.phoneToken, dto.phone);
    // The booking fixes its prices, so they are read fresh, never from a stale cache. The
    // limits of the promotions they use are re-checked under their lock in the transaction.
    const pricing = this.pricing.open(locationId, PricingMode.STORE, {
      kind: QuoteSubjectKind.VISIT,
      channel: internal ? PromotionChannel.ADMIN : PromotionChannel.ONLINE,
      visitStartAt: startAt,
      clientId: manual?.clientId ?? null,
      phone: anonymous ? null : (dto.phone ?? null),
      promoCode: dto.promoCode ?? null,
      choice: internal ? discountChoices(dto) : undefined,
      abonements: withAbonements,
      abonementChoice: withAbonements
        ? abonementChoices(dto, internal)
        : undefined,
    });
    // A session with a subject always has a context.
    const pricingContext = (await pricing.context())!;
    const scheduleRequest = {
      locationId,
      bundleId: selection.bundleId,
      services: selection.services,
      pricing,
      startAt,
      executionMode: selection.executionMode,
      requestedStaffId: dto.staffId,
      staffAssignments: dto.staffAssignments,
      timezone: location.timezone,
      manualItems: dto.items ?? [],
      customEndAt,
      // Custom time is the journal's "book anyway": the staff member's schedule is not checked.
      allowConflicts: isCustomTime,
      // A master booking for themselves takes the services they can do; colleagues the rest.
      preferredStaffId: input.ownStaffId,
      // The staff member the guest saw with the slot, or the booking dialog showed.
      preferredStaffIds: dto.preferredStaffIds,
      // Read from the fresh location, so a rule change is applied to the very next booking.
      staffRule: location.anyStaffRule,
      pricingContext,
    };
    const scheduled = await this.scheduling.schedule(scheduleRequest);
    // The guest (or the administrator, who sends the total of the dialog) agreed to a total;
    // a price edited meanwhile or another staff member must be confirmed again.
    const checksTotal = !internal || manual?.expectedTotal != null;
    const checkTeam = (team: ScheduledBooking) => {
      if (checksTotal) this.assertExpectedTotal(dto, team.items, team.promoCode);
      // The booking dialog saves the staff it showed: another one is confirmed again too.
      if (internal)
        this.assertPreferredStaff(dto, team.items, team.promoCode);
      if (
        input.ownStaffId &&
        !team.items.some((item) => item.staffId === input.ownStaffId)
      )
        throw new AppException(
          ErrorCode.BOOKING_OWN_STAFF_REQUIRED,
          HttpStatus.FORBIDDEN,
        );
    };
    checkTeam(scheduled);
    const items = scheduled.items;
    const envelopeStart = new Date(
      Math.min(...items.map((item) => item.startAt.getTime())),
    );
    const envelopeEnd = new Date(
      Math.max(...items.map((item) => item.endAt.getTime())),
    );
    // Confirmation is for online requests; staff booking from the journal has already agreed.
    // A completed status needs no permission beyond creating the booking, as on a status change.
    const plannedStatus =
      requestedStatus ??
      initialBookingStatus(
        isCustomTime,
        envelopeEnd,
        location.isBookingConfirmationRequired && !internal,
        new Date(),
      );
    // Paying a visit that has started completes it, as on an existing booking.
    const status =
      paymentPlan?.payment &&
      completesOnPayment(
        { status: plannedStatus, startAt: envelopeStart },
        paymentPlan.now,
      )
        ? BookingStatus.COMPLETED
        : plannedStatus;
    // Staff may add the missing email of a client they picked; it is saved with the booking.
    const clientEmailToFill =
      client.picked && !client.picked.email && dto.email ? dto.email : null;

    const products = manual?.products ?? [];
    // Products are priced in the context of the new booking before it is written: a promo
    // code that applies only to them is kept with the booking (docs/pricing-stage7-api.md).
    // They go by the client the booking gets, from the same price book.
    const visitPricing = pricing.forSubject({
      kind: QuoteSubjectKind.VISIT,
      channel: internal ? PromotionChannel.ADMIN : PromotionChannel.ONLINE,
      visitStartAt: envelopeStart,
      clientId: client.known.id,
      phone: client.known.id || anonymous ? null : (dto.phone ?? null),
      promoCode: dto.promoCode ?? null,
    });
    const productQuote =
      products.length > 0
        ? (
            await this.orders.priceVisitProducts(
              visitPricing,
              {
                bookingId: null,
                servicesListTotal: items.reduce(
                  (sum, item) => sum.plus(item.listPrice),
                  new Prisma.Decimal(0),
                ),
              },
              products,
              { canReadPurchaseCost: false },
            )
          ).quote
        : null;
    const productRuleIds = (productQuote?.lines ?? []).flatMap((line) =>
      promotionRuleIds(line.adjustments),
    );

    return {
      locationId,
      brandId: location.brandId,
      timezone: location.timezone,
      currency: location.currency,
      internal,
      client,
      clientEmailToFill,
      scheduleRequest,
      scheduled,
      attribution,
      traffic: input.traffic,
      executionMode: selection.executionMode,
      bundleId: selection.bundleId,
      bundleTitle: selection.bundleTitle,
      startAt: envelopeStart,
      endAt: envelopeEnd,
      status,
      isCustomTime,
      notifyClient: internal ? (manual?.notifyClient ?? true) : true,
      notes: dto.notes ?? null,
      internalNotes: manual?.internalNotes ?? null,
      certificateCode,
      products,
      productPromoCode: productQuote?.promoCode ?? null,
      canOverridePrice: input.canOverridePrice,
      actor: input.actor,
      paymentPlan,
      // Services and products together (docs/pricing-stage7-api.md).
      holdLimits: (tx, held) =>
        visitPricing.holdLimits(tx, [
          ...held.flatMap((item) => promotionRuleIds(item.priceAdjustments)),
          ...productRuleIds,
        ]),
      // A visit of an abonement taken meanwhile: AUTO lines are priced again and the total
      // checked as above, an ACCOUNT pick is 409 ABONEMENT_NOT_APPLICABLE.
      holdAbonements: (tx, team) =>
        this.abonements.holdForCreate(tx, {
          brandId: location.brandId,
          clientId: client.known.id,
          scheduled: team,
          context: pricingContext,
          onRepriced: (again) => {
            if (checksTotal)
              this.assertExpectedTotal(dto, again.items, again.promoCode);
          },
        }),
      checkTeam,
      admitPhone: internal
        ? null
        : (tx) =>
            this.phoneGuard.admit(
              tx,
              locationId,
              dto.phone.trim(),
              (dto as PublicCreateBookingDto).phoneVerificationId,
              input.ip,
            ),
    };
  }

  /**
   * An online guest (or the booking dialog, with expectedTotal) books at the total they saw.
   * If the recalculated total is higher, nothing is created and the client retries with the
   * new total (409 PRICE_CHANGED); a lower one is booked (docs/loyalty-stage3-api.md, section 9).
   */
  private assertExpectedTotal(
    dto: CreateBookingDto,
    items: ResolvedBookingItem[],
    promoCode: PromoCodeResult | null,
  ): void {
    const expected = expectedTotalOf(dto);
    const recount = recountedServices(expected, items, promoCode);
    if (expected !== null && new Prisma.Decimal(recount.total).lte(expected))
      return;
    throw new AppException(
      ErrorCode.PRICE_CHANGED,
      HttpStatus.CONFLICT,
      recount,
    );
  }

  /**
   * The booking dialog sends the staff it showed (preferredStaffIds). One of them was taken
   * meanwhile and the rule gave another at the same total: 409 BOOKING_STAFF_CHANGED with the
   * recounted team, nothing is created; the dialog shows the new staff and saves again. A
   * higher total is PRICE_CHANGED first, a lower one is BOOKING_STAFF_CHANGED too.
   */
  private assertPreferredStaff(
    dto: ManualCreateBookingDto | PublicCreateBookingDto,
    items: ResolvedBookingItem[],
    promoCode: PromoCodeResult | null,
  ): void {
    if (!staffChanged(dto.preferredStaffIds, items)) return;
    throw new AppException(
      ErrorCode.BOOKING_STAFF_CHANGED,
      HttpStatus.CONFLICT,
      recountedServices(expectedTotalOf(dto), items, promoCode),
    );
  }

  /**
   * The booking's client before the transaction: none for an anonymous booking, the one picked
   * by clientId on a manual booking, or the one known by phone (a new phone gets its client in
   * the booking transaction).
   */
  private async clientDraft(
    brandId: string,
    dto: CreateBookingDto,
    manual: ManualCreateBookingDto | null,
  ): Promise<BookingClientDraft> {
    // createManual has already rejected clientId together with anonymous.
    if (manual?.clientId) {
      const picked = await this.clients.findForBooking(brandId, manual.clientId);
      if (!picked)
        throw new AppException(
          ErrorCode.BOOKING_CLIENT_NOT_FOUND,
          HttpStatus.NOT_FOUND,
        );
      return { known: bookingClient(picked), picked, byPhone: null };
    }
    if (manual?.anonymous === true)
      return {
        known: {
          id: null,
          firstName: dto.firstName?.trim() ?? '',
          lastName: dto.lastName?.trim() ?? '',
          phone: dto.phone?.trim() || null,
          email: dto.email ?? null,
          bannedAt: null,
        },
        picked: null,
        byPhone: null,
      };
    const firstName = dto.firstName?.trim();
    const phone = dto.phone?.trim();
    if (!firstName || !phone)
      throw new AppException(
        ErrorCode.BOOKING_CLIENT_CONTACTS_REQUIRED,
        HttpStatus.BAD_REQUEST,
      );
    const byPhone = {
      phone,
      firstName,
      lastName: dto.lastName?.trim() || '',
      email: dto.email ?? null,
    };
    const found = await this.clients.findByPhoneForBooking(brandId, phone);
    return {
      known: found
        ? bookingClient(found)
        : { id: null, ...byPhone, bannedAt: null },
      picked: null,
      byPhone,
    };
  }
}
