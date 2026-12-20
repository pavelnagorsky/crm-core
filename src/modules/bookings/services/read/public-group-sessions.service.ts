import { HttpStatus, Injectable } from '@nestjs/common';
import {
  BookingVisibility,
  GroupSession,
  LocationFeature,
} from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { publicDatePage } from '../../../calendar/rules/public-date-page.rules.js';
import { GroupSessionsFacade } from '../../../group-sessions/group-sessions.facade.js';
import { GroupWaitlistFacade } from '../../../group-sessions/group-waitlist.facade.js';
import { LocationService } from '../../../location/services/location.service.js';
import { PromotionChannel } from '../../../pricing/engine/enums/promotion-channel.enum.js';
import { PricingMode } from '../../../pricing/enums/pricing-mode.enum.js';
import { QuoteSubjectKind } from '../../../pricing/enums/quote-subject-kind.enum.js';
import { PricingFacade } from '../../../pricing/pricing.facade.js';
import { ClientBookingSlotsRequestDto } from '../../dto/client-booking-slots-request.dto.js';
import { PublicGroupSessionDaysRequestDto } from '../../dto/public-group-session-days-request.dto.js';
import { PublicGroupSessionsRequestDto } from '../../dto/public-group-sessions-request.dto.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { GroupSessionFilter } from '../../interfaces/group-session-filter.interface.js';
import { OpenGroupSession } from '../../interfaces/open-group-session.interface.js';
import { PublicGroupSessionDate } from '../../interfaces/public-group-session-date.interface.js';
import { PublicGroupSession } from '../../interfaces/public-group-session.interface.js';
import { PublicGroupSessionsDay } from '../../interfaces/public-group-sessions-day.interface.js';
import { PublicVisitPrice } from '../../interfaces/public-visit-price.interface.js';
import { assertClientCanManageBooking } from '../../rules/booking-client.rules.js';
import { visitTimeAt } from '../../rules/booking-visit-time.rules.js';
import { isSessionOpenOnline } from '../../rules/group-participant.rules.js';
import { publicVisitPrice } from '../../rules/public-visit-price.rules.js';
import { BookingMovePricing } from '../booking-move-pricing.service.js';
import { SessionSeatsReader } from './session-seats.service.js';

type Settings = Awaited<ReturnType<LocationService['getBookingSettings']>>;

/**
 * The online schedule of group sessions (docs/companies-groups-tech.md, 6.5). The reads do not
 * grow with the number of sessions: the sessions, their seats, one price book.
 */
@Injectable()
export class PublicGroupSessionsService {
  constructor(
    private readonly sessions: GroupSessionsFacade,
    private readonly seats: SessionSeatsReader,
    private readonly locations: LocationService,
    private readonly pricing: PricingFacade,
    private readonly movePricing: BookingMovePricing,
    private readonly waitlists: GroupWaitlistFacade,
  ) {}

  /** A page of the schedule, full sessions too, each with the price of one seat. */
  async list(
    locationId: string,
    dto: PublicGroupSessionsRequestDto,
    now = new Date(),
  ): Promise<PublicGroupSessionsDay[]> {
    const settings = await this.openLocation(locationId);
    if (!settings) return [];
    const { today, windowEnd } = this.window(settings, now);
    const page = publicDatePage(dto, today, windowEnd);
    if (!page) return [];
    const open = await this.open(locationId, settings, page, dto, now);
    if (open.length === 0) return [];
    const quote = await this.seatQuote(
      locationId,
      settings.timezone,
      dto.promoCode,
    );
    return this.byDay(
      // A service taken off sale keeps its sessions, guests do not see them.
      open.filter((session) => quote.canPrice(session.serviceId)),
      settings.timezone,
      (session) => quote.price(session, 1),
    );
  }

  /** What `seats` places of a session cost a guest now, as the schedule shows it. */
  async priceOf(
    session: GroupSession,
    seats: number,
  ): Promise<PublicVisitPrice> {
    const { timezone } = await this.locations.getBookingSettings(
      session.locationId,
    );
    const quote = await this.seatQuote(session.locationId, timezone, undefined);
    return quote.price(session, seats);
  }

  /** The days of the whole booking window with sessions. */
  async days(
    locationId: string,
    dto: PublicGroupSessionDaysRequestDto,
    now = new Date(),
  ): Promise<PublicGroupSessionDate[]> {
    const settings = await this.openLocation(locationId);
    if (!settings) return [];
    const { today, windowEnd } = this.window(settings, now);
    const [open, book] = await Promise.all([
      this.open(locationId, settings, { from: today, to: windowEnd }, dto, now),
      this.pricing.open(locationId, PricingMode.PREVIEW).book(),
    ]);
    const days = new Map<string, boolean>();
    for (const { serviceId, startAt, seatsLeft } of open) {
      if (!this.pricing.canPrice(book, null, [serviceId], [])) continue;
      const date = TimeUtils.zonedDateStr(startAt, settings.timezone);
      days.set(date, days.get(date) === true || seatsLeft > 0);
    }
    return [...days].map(([date, hasSeats]) => ({ date, hasSeats }));
  }

  /**
   * Sessions of the same service a guest can move their seats to, at the price the booking would
   * have there. Their own session is in the list too: the page shows it as theirs.
   */
  async listForMove(
    booking: BookingWithItems,
    dto: ClientBookingSlotsRequestDto,
    now = new Date(),
  ): Promise<PublicGroupSessionsDay[]> {
    const { locationId, groupSessionId, partySize } = booking;
    const settings = await this.locations.getBookingSettings(locationId);
    assertClientCanManageBooking(booking, settings, now);
    if (groupSessionId === null)
      throw new AppException(
        ErrorCode.BOOKING_NOT_IN_GROUP_SESSION,
        HttpStatus.CONFLICT,
      );
    const { today, windowEnd } = this.window(settings, now);
    const page = publicDatePage(dto, today, windowEnd);
    if (!page) return [];
    const { serviceId } = booking.items[0];
    const [open, quote] = await Promise.all([
      this.open(locationId, settings, page, { serviceId }, now),
      this.movePricing.open(booking),
    ]);
    return this.byDay(
      open.filter(
        ({ id, seatsLeft }) => id === groupSessionId || seatsLeft >= partySize,
      ),
      settings.timezone,
      ({ startAt, endAt, staffId }) =>
        quote({ startAt, session: { staffId, endAt } }),
    );
  }

  /** Null - the location holds no group sessions; 403 when it takes no online bookings. */
  private async openLocation(locationId: string): Promise<Settings | null> {
    const settings = await this.locations.getBookingSettings(locationId);
    if (settings.bookingVisibility === BookingVisibility.PRIVATE)
      throw new AppException(
        ErrorCode.BOOKING_NOT_AVAILABLE,
        HttpStatus.FORBIDDEN,
      );
    return settings.features.includes(LocationFeature.GROUPS) ? settings : null;
  }

  /**
   * Prices of seats for an unknown online guest: only promotions without client conditions, and
   * the code. One price book for any number of sessions.
   */
  private async seatQuote(
    locationId: string,
    timezone: string,
    promoCode: string | undefined,
  ) {
    const pricing = this.pricing.open(locationId, PricingMode.PREVIEW, {
      kind: QuoteSubjectKind.VISIT,
      channel: PromotionChannel.ONLINE,
      visitStartAt: null,
      promoCode: promoCode ?? null,
    });
    const book = await pricing.book();
    const context =
      book.promotionRules().length > 0 ? await pricing.context() : null;
    return {
      canPrice: (serviceId: string) =>
        this.pricing.canPrice(book, null, [serviceId], []),
      price: (
        { serviceId, staffId, startAt, endAt }: GroupSession,
        people: number,
      ) =>
        publicVisitPrice(
          book,
          null,
          [
            {
              serviceId,
              staffId,
              customPrice: null,
              people,
              span: { startMs: startAt.getTime(), endMs: endAt.getTime() },
            },
          ],
          visitTimeAt(startAt, timezone),
          context && { ...context, visitStartMs: startAt.getTime() },
        ),
    };
  }

  private window(settings: Settings, now: Date) {
    const today = TimeUtils.zonedDateStr(now, settings.timezone);
    return {
      today,
      windowEnd: TimeUtils.addDaysStr(
        today,
        settings.advanceBookingWindowDays - 1,
      ),
    };
  }

  /** Sessions of the local days a guest can still book, with the seats left. */
  private async open(
    locationId: string,
    settings: Settings,
    { from, to }: { from: string; to: string },
    { serviceId, staffId }: GroupSessionFilter,
    now: Date,
  ): Promise<OpenGroupSession[]> {
    const { timezone } = settings;
    const listed = await this.sessions.listOpened({
      locationId,
      startAt: TimeUtils.zonedDateStart(from, timezone),
      endAt: TimeUtils.zonedDateStart(TimeUtils.addDaysStr(to, 1), timezone),
      serviceId,
      staffId,
    });
    const open = listed.filter((session) =>
      isSessionOpenOnline(session, settings, now),
    );
    const seats = await this.seats.read(open, undefined, now);
    return open.map((session) => {
      const { seatsLeft } = seats.get(session.id)!;
      return {
        ...session,
        seatsLeft,
        waitlistUntil:
          seatsLeft === 0
            ? this.waitlists.openUntil(
                session,
                settings.waitlistCutoffMinutes,
                now,
              )
            : null,
      };
    });
  }

  private byDay(
    sessions: readonly OpenGroupSession[],
    timezone: string,
    priceOf: (session: OpenGroupSession) => PublicVisitPrice,
  ): PublicGroupSessionsDay[] {
    const days = new Map<string, PublicGroupSession[]>();
    const timeOf = (at: Date) =>
      TimeUtils.minutesToHHmm(TimeUtils.dateToMinutes(at, timezone));
    for (const session of sessions) {
      const date = TimeUtils.zonedDateStr(session.startAt, timezone);
      const { price, listPrice, promotionId } = priceOf(session);
      const list = days.get(date) ?? [];
      list.push({
        id: session.id,
        serviceId: session.serviceId,
        staffId: session.staffId,
        staffName: session.staffName,
        time: timeOf(session.startAt),
        endTime: timeOf(session.endAt),
        price,
        listPrice,
        promotionId,
        seatsLeft: session.seatsLeft,
        waitlistUntil: session.waitlistUntil,
      });
      days.set(date, list);
    }
    return [...days].map(([date, list]) => ({ date, sessions: list }));
  }
}
