import { HttpStatus, Injectable } from '@nestjs/common';
import { actionNow } from '../../../../shared/time/action-clock.js';
import { ReferralInvalidReason } from '../../../clients/enums/referral-invalid-reason.enum.js';
import { BookingVisibility, Location, Prisma } from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { ClientsService } from '../../../clients/services/clients.service.js';
import { GroupSessionsFacade } from '../../../group-sessions/group-sessions.facade.js';
import { LocationService } from '../../../location/services/location.service.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { LoyaltyFacade } from '../../../loyalty/loyalty.facade.js';
import { OrdersFacade } from '../../../orders/orders.facade.js';
import { PromotionChannel } from '../../../pricing/engine/enums/promotion-channel.enum.js';
import { PromoCodeResult } from '../../../pricing/engine/interfaces/promo-code-result.interface.js';
import { QuoteContext } from '../../../pricing/engine/interfaces/quote-context.interface.js';
import { PricingSession } from '../../../pricing/session/pricing-session.js';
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
import { ResolvedBookingSelection } from '../../interfaces/resolved-booking-selection.interface.js';
import { BookingScheduleRequest } from '../../interfaces/booking-schedule-request.interface.js';
import { ScheduledBooking } from '../../interfaces/scheduled-booking.interface.js';
import {
  abonementChoices,
  assertManualStages,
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
    private readonly staff: StaffService,
    private readonly sessions: GroupSessionsFacade,
  ) {}

  /**
   * The active staff profile in the location of the user creating a visit in the cabinet,
   * whatever their permissions (A6). Null online and for a user without one.
   */
  private async creatorStaffId(
    locationId: string,
    actor: AuditActor | null,
  ): Promise<string | null> {
    if (!actor?.id) return null;
    const profiles = await this.staff.accessProfilesForUser(actor.id);
    return (
      profiles.find((profile) => profile.locationId === locationId)?.id ?? null
    );
  }

  async prepare(
    locationId: string,
    input: BookingCreateInput,
  ): Promise<PreparedBookingCreate> {
    const { attribution, dto, paymentPlan } = input;
    const internal = input.actor !== null;
    // A guest of the waitlist is booked by the system: the online limits were checked when they joined.
    const trusted = internal || input.waitlist !== undefined;
    const manual = internal ? (dto as ManualCreateBookingDto) : null;
    const location = await this.bookableLocation(locationId, trusted);
    const session = dto.groupSessionId
      ? await this.sessions.forBooking(locationId, dto.groupSessionId)
      : null;
    const startAt =
      session?.startAt ?? TimeUtils.localToUtc(dto.startAt, location.timezone);
    this.assertRequestedStatus(manual, startAt);
    if (!session) assertManualStages(manual?.items);
    const client = await this.admittedClient(location.brandId, input, manual);
    await this.assertReferrer(
      location.brandId,
      input.traffic.referredById,
      client.known.id,
    );
    // The code the client names is checked before anything is priced or locked: a certificate
    // that cannot be used is the guest's to fix first. The price of the booking does not change.
    const certificateCode = dto.certificateCode?.trim()
      ? await this.loyalty.assertCodeForBooking(locationId, dto.certificateCode)
      : null;
    const selection = await this.selection.resolveForBooking(
      locationId,
      dto,
      trusted,
    );
    const isCustomTime = manual?.isCustomTime === true;
    const pricing = await this.openPricing(
      locationId,
      location.brandId,
      input,
      manual,
      startAt,
    );
    // A session with a subject always has a context.
    const pricingContext = (await pricing.context())!;
    const scheduleRequest = this.scheduleRequest(location, input, selection, {
      pricing,
      pricingContext,
      startAt,
      isCustomTime,
    });
    const scheduled = await this.scheduling.schedule(scheduleRequest);
    // The guest (or the administrator, who sends the total of the dialog) agreed to a total;
    // a price edited meanwhile or another staff member must be confirmed again.
    const checksTotal =
      !input.isDraft &&
      !input.trusted?.acceptsAnyTotal &&
      ((!internal && !input.waitlist) || manual?.expectedTotal != null);
    const checkTeam = this.teamCheck(input, checksTotal);
    checkTeam(scheduled);
    const envelope = this.envelope(scheduled.items);
    const status = this.bookingStatus(
      location,
      input,
      // Added to a class that is over, a participant has been there.
      isCustomTime || (internal && session !== null),
      envelope,
    );
    const { visitPricing, productPromoCode, productRuleIds } =
      await this.priceProducts(
        pricing,
        input,
        client,
        envelope.startAt,
        scheduled.items,
      );

    return {
      locationId,
      brandId: location.brandId,
      timezone: location.timezone,
      currency: location.currency,
      internal,
      client,
      // Staff may add the missing email of a client they picked; it is saved with the booking.
      clientEmailToFill:
        client.picked && !client.picked.email && dto.email ? dto.email : null,
      scheduleRequest,
      scheduled,
      session: selection.session,
      seriesMemberId: input.seriesMemberId ?? null,
      waitlist: input.waitlist ?? null,
      allowOverbook: manual?.allowOverbook === true,
      attribution,
      traffic: input.traffic,
      bundleId: selection.bundleId,
      bundleTitle: selection.bundleTitle,
      startAt: envelope.startAt,
      endAt: envelope.endAt,
      status,
      isCustomTime,
      notifyClient: internal ? (manual?.notifyClient ?? true) : true,
      notes: dto.notes ?? null,
      internalNotes: manual?.internalNotes ?? null,
      certificateCode,
      products: manual?.products ?? [],
      productPromoCode,
      canOverridePrice: input.canOverridePrice,
      actor: input.actor,
      creatorStaffId: await this.creatorStaffId(locationId, input.actor),
      paymentPlan,
      onInserted: input.onInserted ?? null,
      ...this.transactionHooks(locationId, location.brandId, input, {
        client,
        pricingContext,
        visitPricing,
        productRuleIds,
        checksTotal,
      }),
      checkTeam,
    };
  }

  private assertRequestedStatus(
    manual: ManualCreateBookingDto | null,
    startAt: Date,
  ): void {
    const requestedStatus = manual?.status;
    if (
      requestedStatus &&
      !canHaveStatus(requestedStatus, startAt, actionNow())
    )
      throw new AppException(
        ErrorCode.BOOKING_STATUS_BEFORE_START,
        HttpStatus.BAD_REQUEST,
      );
  }

  /** The location of the booking; a private one takes bookings from staff only. */
  private async bookableLocation(
    locationId: string,
    internal: boolean,
  ): Promise<Location> {
    const location = await this.locations.findById(locationId);
    if (!location)
      throw new AppException(
        ErrorCode.BOOKING_BUSINESS_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    if (!internal && location.bookingVisibility === BookingVisibility.PRIVATE)
      throw new AppException(
        ErrorCode.BOOKING_NOT_AVAILABLE,
        HttpStatus.FORBIDDEN,
      );
    return location;
  }

  private async openPricing(
    locationId: string,
    brandId: string,
    input: BookingCreateInput,
    manual: ManualCreateBookingDto | null,
    startAt: Date,
  ): Promise<PricingSession> {
    const { dto } = input;
    const internal = input.actor !== null;
    const anonymous = manual?.anonymous === true;
    // Abonements are personal: staff see them, a guest only with a token of the booking phone.
    const withAbonements = internal
      ? !anonymous
      : input.waitlist
        ? input.waitlist.entry.byAbonement
        : input.trusted !== undefined ||
          (await this.abonements.phoneTokenMatches(
            input.phoneToken,
            dto.phone,
            brandId,
          ));
    // The booking fixes its prices, so they are read fresh, never from a stale cache. The
    // limits of the promotions they use are re-checked under their lock in the transaction.
    return this.pricing.open(locationId, PricingMode.STORE, {
      kind: QuoteSubjectKind.VISIT,
      channel: internal ? PromotionChannel.ADMIN : PromotionChannel.ONLINE,
      visitStartAt: startAt,
      clientId: this.pickedClientId(input, manual),
      phone: anonymous ? null : (dto.phone ?? null),
      promoCode: dto.promoCode ?? null,
      choice: internal ? discountChoices(dto) : undefined,
      abonements: withAbonements,
      abonementChoice: withAbonements
        ? abonementChoices(dto, internal)
        : undefined,
    });
  }

  private scheduleRequest(
    location: Location,
    input: BookingCreateInput,
    selection: ResolvedBookingSelection,
    {
      pricing,
      pricingContext,
      startAt,
      isCustomTime,
    }: {
      pricing: PricingSession;
      pricingContext: QuoteContext;
      startAt: Date;
      isCustomTime: boolean;
    },
  ): BookingScheduleRequest {
    const { dto } = input;
    const manual =
      input.actor !== null ? (dto as ManualCreateBookingDto) : null;
    return {
      locationId: location.id,
      bundleId: selection.bundleId,
      services: selection.services,
      pricing,
      startAt,
      session: selection.session,
      requestedStaffId: dto.staffId,
      staffAssignments: dto.staffAssignments,
      timezone: location.timezone,
      manualItems: manual?.items ?? [],
      customEndAt:
        isCustomTime && manual?.endAt
          ? TimeUtils.localToUtc(manual.endAt, location.timezone)
          : null,
      // Custom time is the journal's "book anyway": the staff member's schedule is not checked.
      allowConflicts: isCustomTime,
      onlineOnly: input.actor === null,
      // A master booking for themselves takes the services they can do; colleagues the rest.
      preferredStaffId: input.ownStaffId,
      // The staff member the guest saw with the slot, or the booking dialog showed.
      preferredStaffIds: dto.preferredStaffIds,
      // Read from the fresh location, so a rule change is applied to the very next booking.
      staffRule: location.anyStaffRule,
      pricingContext,
    };
  }

  /** The checks of a team, the prepared one and one picked again under the lock. */
  private teamCheck(
    input: BookingCreateInput,
    checksTotal: boolean,
  ): (team: ScheduledBooking) => void {
    const { dto } = input;
    const internal = input.actor !== null;
    return (team) => {
      if (checksTotal)
        this.assertExpectedTotal(dto, team.items, team.promoCode);
      // The booking dialog and the bot save the staff they showed: another one is confirmed again too.
      if (internal || (input.trusted && !input.isDraft))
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
  }

  private bookingStatus(
    location: Location,
    input: BookingCreateInput,
    isCustomTime: boolean,
    envelope: { startAt: Date; endAt: Date },
  ): BookingStatus {
    const internal = input.actor !== null;
    const { paymentPlan } = input;
    // Confirmation is for online requests; staff booking from the journal has already agreed.
    // A completed status needs no permission beyond creating the booking, as on a status change.
    const plannedStatus =
      (internal ? (input.dto as ManualCreateBookingDto).status : undefined) ??
      initialBookingStatus(
        isCustomTime,
        envelope.endAt,
        location.isBookingConfirmationRequired && !internal,
        actionNow(),
      );
    // Paying a visit that has started completes it, as on an existing booking.
    return paymentPlan?.payment &&
      completesOnPayment(
        { status: plannedStatus, startAt: envelope.startAt },
        paymentPlan.now,
      )
      ? BookingStatus.COMPLETED
      : plannedStatus;
  }

  /**
   * Products are priced in the context of the new booking before it is written: a promo
   * code that applies only to them is kept with the booking (docs/pricing-stage7-api.md).
   * They go by the client the booking gets, from the same price book.
   */
  private async priceProducts(
    pricing: PricingSession,
    input: BookingCreateInput,
    client: BookingClientDraft,
    visitStartAt: Date,
    items: readonly ResolvedBookingItem[],
  ) {
    const { dto } = input;
    const internal = input.actor !== null;
    const manual = internal ? (dto as ManualCreateBookingDto) : null;
    const anonymous = manual?.anonymous === true;
    const products = manual?.products ?? [];
    const visitPricing = pricing.forSubject({
      kind: QuoteSubjectKind.VISIT,
      channel: internal ? PromotionChannel.ADMIN : PromotionChannel.ONLINE,
      visitStartAt,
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
    return {
      visitPricing,
      productPromoCode: productQuote?.promoCode ?? null,
      productRuleIds: (productQuote?.lines ?? []).flatMap((line) =>
        promotionRuleIds(line.adjustments),
      ),
    };
  }

  /** From the first item start to the last item end. */
  private envelope(items: readonly ResolvedBookingItem[]): {
    startAt: Date;
    endAt: Date;
  } {
    return {
      startAt: new Date(
        Math.min(...items.map((item) => item.startAt.getTime())),
      ),
      endAt: new Date(Math.max(...items.map((item) => item.endAt.getTime()))),
    };
  }

  /** What the booking transaction runs under its locks. */
  private transactionHooks(
    locationId: string,
    brandId: string,
    input: BookingCreateInput,
    {
      client,
      pricingContext,
      visitPricing,
      productRuleIds,
      checksTotal,
    }: {
      client: BookingClientDraft;
      pricingContext: QuoteContext;
      visitPricing: PricingSession;
      productRuleIds: (string | null)[];
      checksTotal: boolean;
    },
  ): Pick<
    PreparedBookingCreate,
    'holdLimits' | 'holdAbonements' | 'admitPhone'
  > {
    const { dto } = input;
    return {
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
          brandId,
          clientId: client.known.id,
          scheduled: team,
          context: pricingContext,
          onRepriced: (again) => {
            if (checksTotal)
              this.assertExpectedTotal(dto, again.items, again.promoCode);
          },
        }),
      admitPhone:
        input.actor !== null
          ? null
          : input.waitlist
            ? // The phone was checked when the guest joined.
              () =>
                Promise.resolve({
                  unverified: input.waitlist!.entry.phoneUnverified,
                  requestIp: input.waitlist!.entry.requestIp,
                })
            : input.trusted
              ? async (tx) => {
                  await input.trusted!.admitVisit(tx);
                  return { unverified: false, requestIp: null };
                }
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
   * «Кто порекомендовал» of a manual booking is another client of the brand
   * (docs/loyalty-stage2-api.md, section 7): 400 REFERRAL_INVALID otherwise.
   */
  private async assertReferrer(
    brandId: string,
    referredById: string | null | undefined,
    clientId: string | null,
  ): Promise<void> {
    if (!referredById) return;
    if (referredById === clientId)
      throw new AppException(
        ErrorCode.REFERRAL_INVALID,
        HttpStatus.BAD_REQUEST,
        {
          reason: ReferralInvalidReason.SELF,
        },
      );
    if (!(await this.clients.findForBooking(brandId, referredById)))
      throw new AppException(
        ErrorCode.REFERRAL_INVALID,
        HttpStatus.BAD_REQUEST,
        {
          reason: ReferralInvalidReason.OTHER_BRAND,
        },
      );
  }

  /** The client named by a card, not by a phone: staff picked it or linked the guest to it. */
  private pickedClientId(
    input: BookingCreateInput,
    manual: ManualCreateBookingDto | null,
  ): string | null {
    return manual?.clientId ?? input.trusted?.clientId ?? null;
  }

  /** A banned guest is refused before anything is priced; the transaction checks it again. */
  private async admittedClient(
    brandId: string,
    input: BookingCreateInput,
    manual: ManualCreateBookingDto | null,
  ): Promise<BookingClientDraft> {
    const client = await this.clientDraft(
      brandId,
      input.dto,
      this.pickedClientId(input, manual),
      manual?.anonymous === true,
    );
    if (isSelfBookingBlocked(input.attribution.channel, client.known.bannedAt))
      throw new AppException(ErrorCode.CLIENT_BANNED, HttpStatus.FORBIDDEN);
    return client;
  }

  /**
   * The booking's client before the transaction: none for an anonymous booking, the one picked
   * by clientId (a manual booking, a linked guest of the bot), or the one known by phone (a new phone gets its client in
   * the booking transaction).
   */
  private async clientDraft(
    brandId: string,
    dto: CreateBookingDto,
    clientId: string | null,
    anonymous: boolean,
  ): Promise<BookingClientDraft> {
    // createManual has already rejected clientId together with anonymous.
    if (clientId) {
      const picked = await this.clients.findForBooking(brandId, clientId);
      if (!picked)
        throw new AppException(
          ErrorCode.BOOKING_CLIENT_NOT_FOUND,
          HttpStatus.NOT_FOUND,
        );
      return { known: bookingClient(picked), picked, byPhone: null };
    }
    if (anonymous)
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
