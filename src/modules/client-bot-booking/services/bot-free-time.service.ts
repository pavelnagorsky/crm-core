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
import { DayTimes } from '../interfaces/day-times.interface.js';
import { FreeDay } from '../interfaces/free-day.interface.js';
import { FreeTimeWish } from '../interfaces/free-time-wish.interface.js';
import { VisitRequest } from '../interfaces/visit-request.interface.js';
import { otherDays } from '../rules/other-days.js';
import { fitTimes, pickTimes } from '../rules/pick-times.js';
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
    // From today: the days before the asked one are offered too.
    const window = { from: range.today, to: range.last };
    if (await this.isGroup(place.id, request)) {
      const days = await this.sessions.list(
        place.id,
        Object.assign(new PublicGroupSessionsRequestDto(), {
          ...window,
          serviceId: request.serviceIds[0],
          staffId: request.staffId ?? undefined,
          promoCode: request.promoCode ?? undefined,
        }),
        now,
      );
      return firstFit(this.ofSessions(place, days, 1), wish, range.from);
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
      window,
    );
    const free = days
      .filter(({ slots }) => pickTimes(slots, wish).length > 0)
      .map(({ date }) => date);
    const day = free.find((date) => isAsked(date, wish, range.from));
    if (!day) return null;
    const priced = await this.slots.getSlots(
      place.id,
      Object.assign(new PublicAvailableSlotsRequestDto(), {
        ...selection,
        from: day,
        to: day,
      }),
    );
    const [shown] = await this.ofSlots(place, priced);
    return shown ? freeDay(shown, wish, free) : null;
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
      const days = await this.bookings.availableSessions(booking, {
        from: range.today,
        to: range.last,
      });
      const others = days.map(({ date, sessions }) => ({
        date,
        sessions: sessions.filter(({ id }) => id !== booking.groupSessionId),
      }));
      return firstFit(
        this.ofSessions(place, others, booking.partySize),
        wish,
        range.from,
      );
    }
    const isNow = (date: string, time: string) =>
      TimeUtils.localToUtc(`${date}T${time}:00`, place.timezone).getTime() ===
      booking.startAt.getTime();
    // Every page is priced, so the days before the asked one are not read.
    const read: DayTimes[] = [];
    let found: FreeDay | null = null;
    for (const page of pagesOf({ from: range.from, to: range.last })) {
      const days = await this.ofSlots(
        place,
        await this.bookings.availableSlots(booking, page),
      );
      for (const { date, times } of days)
        read.push({
          date,
          times: times.filter(({ time }) => !isNow(date, time)),
        });
      found = firstFit(read, wish, range.from);
      // The next page is read for a day to go on to; a taken day is not looked for there.
      if (found ? found.others.next.length : wish.only) break;
    }
    return found;
  }

  /** Null: the wish is past the booking window. */
  private async rangeOf(
    place: BotPlace,
    wish: FreeTimeWish,
    now: Date,
  ): Promise<{ today: string; from: string; last: string } | null> {
    const { advanceBookingWindowDays } =
      await this.locations.getBookingSettings(place.id);
    const today = TimeUtils.zonedDateStr(now, place.timezone);
    const last = TimeUtils.addDaysStr(today, advanceBookingWindowDays - 1);
    if (wish.only && wish.from && wish.from < today) return null;
    const from = wish.from && wish.from > today ? wish.from : today;
    return from <= last ? { today, from, last } : null;
  }

  private async ofSlots(
    place: BotPlace,
    days: PricedSlotsDay[],
  ): Promise<DayTimes[]> {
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
  ): DayTimes[] {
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

function firstFit(
  days: DayTimes[],
  wish: FreeTimeWish,
  from: string,
): FreeDay | null {
  const free = days.filter(({ times }) => pickTimes(times, wish).length > 0);
  const day = free.find(({ date }) => isAsked(date, wish, from));
  return (
    (day &&
      freeDay(
        day,
        wish,
        free.map(({ date }) => date),
      )) ??
    null
  );
}

function isAsked(date: string, { only }: FreeTimeWish, from: string): boolean {
  return only ? date === from : date >= from;
}

/** `free`: days with the same hours. Null: the last time has just been taken. */
function freeDay(
  { date, times }: DayTimes,
  wish: FreeTimeWish,
  free: string[],
): FreeDay | null {
  const picked = pickTimes(times, wish);
  if (!picked.length) return null;
  return {
    date,
    times: picked,
    hasMore: fitTimes(times, wish).length > picked.length,
    others: otherDays(free, date),
  };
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
