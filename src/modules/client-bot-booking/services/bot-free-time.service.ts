import { Injectable } from '@nestjs/common';
import { ServiceKind, StaffKind } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { PublicAvailableSlotsRequestDto } from '../../bookings/dto/public-available-slots-request.dto.js';
import { PublicGroupSessionsRequestDto } from '../../bookings/dto/public-group-sessions-request.dto.js';
import { BookingWithItems } from '../../bookings/interfaces/booking-with-items.interface.js';
import { PricedSlotsDay } from '../../bookings/interfaces/priced-slots-day.interface.js';
import { PublicGroupSessionsDay } from '../../bookings/interfaces/public-group-sessions-day.interface.js';
import { BookingClientService } from '../../bookings/services/booking-client.service.js';
import { PublicSlotPricingService } from '../../bookings/services/public-slot-pricing.service.js';
import { PublicGroupSessionsService } from '../../bookings/services/read/public-group-sessions.service.js';
import { CalendarFacade } from '../../calendar/calendar.facade.js';
import { MANUAL_SLOT_RANGE_MAX_DAYS } from '../../calendar/constants/slot-limits.constants.js';
import { LocationService } from '../../location/services/location.service.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { BotPlace } from '../interfaces/bot-place.interface.js';
import { DateRange } from '../interfaces/date-range.interface.js';
import { FreeDay } from '../interfaces/free-day.interface.js';
import { FreeTimeWish } from '../interfaces/free-time-wish.interface.js';
import { VisitRequest } from '../interfaces/visit-request.interface.js';
import { pickTimes } from '../rules/pick-times.js';
import { BotPerformers } from './bot-performers.service.js';

/** Free times of the booking page, by the same services the page asks: the first day that answers the wish. */
@Injectable()
export class BotFreeTime {
  constructor(
    private readonly calendar: CalendarFacade,
    private readonly slots: PublicSlotPricingService,
    private readonly sessions: PublicGroupSessionsService,
    private readonly bookings: BookingClientService,
    private readonly catalog: ServiceCatalogFacade,
    private readonly performers: BotPerformers,
    private readonly locations: LocationService,
  ) {}

  /** For a new visit. Null: nothing free answers the wish in the whole booking window. */
  async find(
    place: BotPlace,
    request: VisitRequest,
    wish: FreeTimeWish,
    now = new Date(),
  ): Promise<FreeDay | null> {
    const range = await this.rangeOf(place, wish, now);
    if (!range) return null;
    if (await this.isGroup(place.id, request)) {
      const days = await this.sessions.list(
        place.id,
        Object.assign(new PublicGroupSessionsRequestDto(), {
          ...range,
          serviceId: request.serviceIds[0],
          staffId: request.staffId ?? undefined,
          promoCode: request.promoCode ?? undefined,
        }),
        now,
      );
      return firstFit(this.ofSessions(place, days, 1), wish);
    }
    const selection = {
      ...(request.bundleId
        ? { bundleId: request.bundleId }
        : { serviceIds: request.serviceIds }),
      staffId: request.staffId ?? undefined,
      durations: request.durations.length ? request.durations : undefined,
      promoCode: request.promoCode ?? undefined,
    };
    // The whole window is read once without prices; only the day that is shown is priced.
    const { days } = await this.calendar.getPublicSlotOffers(
      place.id,
      selection,
      range,
    );
    const day = days.find(({ slots }) => pickTimes(slots, wish).length > 0);
    if (!day) return null;
    const priced = await this.slots.getSlots(
      place.id,
      Object.assign(new PublicAvailableSlotsRequestDto(), {
        ...selection,
        from: day.date,
        to: day.date,
      }),
    );
    return firstFit(await this.ofSlots(place, priced), wish);
  }

  /** Where the booking may move. The rules of a change by the client are checked by the booking. */
  async findForMove(
    place: BotPlace,
    booking: BookingWithItems,
    wish: FreeTimeWish,
    now = new Date(),
  ): Promise<FreeDay | null> {
    const range = await this.rangeOf(place, wish, now);
    if (!range) return null;
    if (booking.groupSessionId) {
      const days = await this.bookings.availableSessions(booking, range);
      const others = days.map(({ date, sessions }) => ({
        date,
        sessions: sessions.filter(({ id }) => id !== booking.groupSessionId),
      }));
      return firstFit(this.ofSessions(place, others, booking.partySize), wish);
    }
    const isNow = (date: string, time: string) =>
      TimeUtils.localToUtc(`${date}T${time}:00`, place.timezone).getTime() ===
      booking.startAt.getTime();
    for (const page of pagesOf(range)) {
      const days = await this.ofSlots(
        place,
        await this.bookings.availableSlots(booking, page),
      );
      const day = firstFit(
        days.map(({ date, times }) => ({
          date,
          times: times.filter(({ time }) => !isNow(date, time)),
        })),
        wish,
      );
      if (day) return day;
    }
    return null;
  }

  /** Null: the wish is past the booking window. */
  private async rangeOf(
    place: BotPlace,
    wish: FreeTimeWish,
    now: Date,
  ): Promise<DateRange | null> {
    const { advanceBookingWindowDays } =
      await this.locations.getBookingSettings(place.id);
    const today = TimeUtils.zonedDateStr(now, place.timezone);
    const last = TimeUtils.addDaysStr(today, advanceBookingWindowDays - 1);
    if (wish.only && wish.from && wish.from < today) return null;
    const from = wish.from && wish.from > today ? wish.from : today;
    return from <= last ? { from, to: wish.only ? from : last } : null;
  }

  private async ofSlots(
    place: BotPlace,
    days: PricedSlotsDay[],
  ): Promise<FreeDay[]> {
    const people = new Map(
      (await this.performers.shown(place))
        .filter(({ kind }) => kind === StaffKind.PERSON)
        .map(({ id, name }) => [id, name]),
    );
    return days.map(({ date, slots }) => ({
      date,
      times: slots.map(({ time, price, staffIds }) => ({
        time,
        price: MoneyUtils.format(price),
        staffIds,
        staffNames: [
          ...new Set(staffIds.flatMap((id) => people.get(id) ?? [])),
        ],
        session: null,
      })),
    }));
  }

  private ofSessions(
    { showStaff }: BotPlace,
    days: PublicGroupSessionsDay[],
    seats: number,
  ): FreeDay[] {
    return days.map(({ date, sessions }) => ({
      date,
      times: sessions
        .filter(({ seatsLeft }) => seatsLeft >= seats)
        .map(({ id, time, price, staffId, staffName, seatsLeft }) => ({
          time,
          price: MoneyUtils.format(price),
          staffIds: [staffId],
          staffNames: showStaff ? [staffName] : [],
          session: { id, seatsLeft },
        })),
    }));
  }

  private async isGroup(
    locationId: string,
    { serviceIds }: VisitRequest,
  ): Promise<boolean> {
    const { services } = await this.catalog.loadForBooking(locationId);
    return services.some(
      ({ id, kind }) => id === serviceIds[0] && kind === ServiceKind.GROUP,
    );
  }
}

function firstFit(days: FreeDay[], wish: FreeTimeWish): FreeDay | null {
  for (const { date, times } of days) {
    const picked = pickTimes(times, wish);
    if (picked.length) return { date, times: picked };
  }
  return null;
}

/** Moves are read by pages: a longer range is refused. */
function pagesOf({ from, to }: DateRange): DateRange[] {
  const pages: DateRange[] = [];
  for (let start = from; start <= to;) {
    const end = TimeUtils.addDaysStr(start, MANUAL_SLOT_RANGE_MAX_DAYS - 1);
    pages.push({ from: start, to: end < to ? end : to });
    start = TimeUtils.addDaysStr(end, 1);
  }
  return pages;
}
