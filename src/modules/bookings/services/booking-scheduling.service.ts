import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AnyStaffRule,
  DurationMode,
  GroupSession,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/active-business.where.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { assignStaff } from '../../calendar/rules/assign-staff.js';
import { lineStaffRequest } from '../../calendar/rules/line-staff-request.js';
import { stageIntervals } from '../../calendar/rules/stage-layout.js';
import { CalendarFacade } from '../../calendar/calendar.facade.js';
import { PriceBook } from '../../pricing/engine/price-book.js';
import { VisitTime } from '../../pricing/engine/interfaces/visit-time.interface.js';
import { PricingFacade } from '../../pricing/pricing.facade.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { BookingScheduleRequest } from '../interfaces/booking-schedule-request.interface.js';
import { BookingTeamRequest } from '../interfaces/booking-team-request.interface.js';
import { BookingLineSnapshot } from '../interfaces/booking-line-snapshot.interface.js';
import { ResolvedBookingItem } from '../interfaces/resolved-booking-item.interface.js';
import { ScheduledBooking } from '../interfaces/scheduled-booking.interface.js';
import { BookingStaffRanking } from '../interfaces/booking-staff-ranking.interface.js';
import { StaffRankCandidate } from '../interfaces/staff-rank-candidate.interface.js';
import { storedDiscountChoice } from '../rules/booking-discount-choice.rules.js';
import { storedAbonement } from '../rules/booking-abonement-choice.rules.js';
import { QuoteContext } from '../../pricing/engine/interfaces/quote-context.interface.js';
import { visitTimeAt } from '../rules/booking-visit-time.rules.js';
import { rankStaff } from '../rules/staff-ranking.rules.js';
import { cabinetDuration } from '../../services/rules/booking-line.rules.js';
import { lineSpan } from '../rules/line-span.rules.js';
import { LineTiming } from '../../calendar/interfaces/line-timing.interface.js';
import { BookingStaffLoadService } from './booking-staff-load.service.js';

@Injectable()
export class BookingSchedulingService {
  constructor(
    private readonly db: DatabaseService,
    private readonly staffService: StaffService,
    private readonly calendar: CalendarFacade,
    private readonly pricing: PricingFacade,
    private readonly staffLoad: BookingStaffLoadService,
  ) {}

  /** Staff assigned and the visit priced, with the promo code result of the quote. */
  async schedule(request: BookingScheduleRequest): Promise<ScheduledBooking> {
    const scheduled = await this.scheduleTeam(request);
    if (!scheduled)
      throw new AppException(
        ErrorCode.BOOKING_NO_STAFF_AVAILABLE,
        HttpStatus.CONFLICT,
      );
    return scheduled;
  }

  /**
   * In the booking transaction, under the staff-day locks of every candidate: the "any staff"
   * items picked again by the same rule among the staff free now, read in `tx`. Named staff
   * stay. Null when nobody is free for an item.
   */
  scheduleUnderLock(
    request: BookingScheduleRequest,
    tx: Prisma.TransactionClient,
  ): Promise<ScheduledBooking | null> {
    return this.scheduleTeam(request, tx);
  }

  private async scheduleTeam(
    request: BookingScheduleRequest,
    tx?: Prisma.TransactionClient,
  ): Promise<ScheduledBooking | null> {
    if (request.session) return this.scheduleSession(request, request.session);
    const { book, intervals, visit, staffIds, anyStaff } = await this.team(
      request,
      tx,
    );
    if (!staffIds || !intervals || !visit) return null;
    const placed = await this.placedLines(request, intervals, staffIds, tx);
    return this.pricedTeam(request, {
      book,
      visit,
      staffIds,
      anyStaff,
      placed,
    });
  }

  /** The seats of a group session at its time and staff member. */
  private async scheduleSession(
    request: BookingScheduleRequest,
    session: GroupSession,
  ): Promise<ScheduledBooking> {
    const book = await request.pricing.book();
    this.pricing.assertPriceable(
      book,
      null,
      request.services.map((service) => service.id),
      [],
    );
    return this.pricedTeam(request, {
      book,
      visit: visitTimeAt(session.startAt, request.timezone),
      staffIds: request.services.map(() => session.staffId),
      anyStaff: request.services.map(() => null),
      placed: request.services.map((service) => ({
        startAt: session.startAt,
        endAt: session.endAt,
        serviceDuration: service.durationMinutes,
      })),
    });
  }

  /** The lines at their staff and time with their prices. */
  private async pricedTeam(
    request: BookingScheduleRequest,
    {
      book,
      visit,
      staffIds,
      anyStaff,
      placed,
    }: {
      book: PriceBook;
      visit: VisitTime;
      staffIds: string[];
      anyStaff: (string[] | null)[];
      placed: { startAt: Date; endAt: Date; serviceDuration: number }[];
    },
  ): Promise<ScheduledBooking> {
    const { services, manualItems } = request;
    const context = request.pricingContext ?? null;
    const performers = new Map(
      await Promise.all(
        [...new Set(staffIds)].map(async (id) => {
          const staff = await this.staffService.findById(id);
          return [id, staff] as const;
        }),
      ),
    );
    const staffIdAt = (index: number) => staffIds[index];
    const priceItems = (
      pricingContext: QuoteContext | null,
    ): ScheduledBooking => {
      const context = pricingContext;
      const { lines, promoCode } = this.pricing.quoteWithBook(book, {
        bundleId: request.bundleId,
        lines: services.map((service, index) => {
          const customPrice = manualItems[index]?.customPrice;
          return {
            serviceId: service.id,
            staffId: staffIdAt(index),
            customPrice:
              customPrice == null ? null : new Prisma.Decimal(customPrice),
            span: lineSpan(placed[index]),
            people: service.people,
            ...(service.outsideBundle && { outsideBundle: true }),
            ...(!service.clientShare && { clientShare: false }),
          };
        }),
        visit,
        context,
      });

      const items = services.map((service, index): ResolvedBookingItem => {
        const staffId = staffIdAt(index);
        const price = lines[index];
        return {
          serviceId: service.id,
          staffId,
          sortOrder: index,
          stage: service.stage,
          clientShare: service.clientShare,
          people: service.people,
          startAt: placed[index].startAt,
          endAt: placed[index].endAt,
          serviceTitle: service.title,
          serviceDuration: placed[index].serviceDuration,
          basePrice: price.basePrice,
          staffPrice: price.staffPrice,
          listPrice: price.listPrice,
          discountTotal: price.discountTotal,
          chargedPrice: price.chargedPrice,
          customPrice: price.customPrice,
          priceAdjustments: price.adjustments,
          ...storedDiscountChoice(context?.choice?.[index]),
          ...storedAbonement(price),
          staffName: performers.get(staffId)!.name,
          staffKind: performers.get(staffId)!.kind,
        };
      });
      return {
        items,
        prices: lines,
        promoCode,
        anyStaff,
        reprice: priceItems,
      };
    };
    return priceItems(context);
  }

  /**
   * Staff of each item (services order) as booking creation assigns them: the booking price
   * preview calls it, so the staff member and the price it shows are the ones a booking made
   * with the same request gets. Null when there is no complete team.
   */
  async assignTeam(request: BookingTeamRequest): Promise<string[] | null> {
    return (await this.team(request)).staffIds;
  }

  /**
   * Qualified staff of each item, the free ones at the item interval (all with
   * allowConflicts, busy ranked last), ranked by the location rule with prices from one
   * snapshot, then a complete team. Without a start everyone counts as free, with no day load.
   */
  private async team(
    request: BookingTeamRequest,
    tx?: Prisma.TransactionClient,
  ): Promise<{
    book: PriceBook;
    intervals: { startAt: Date; endAt: Date }[] | null;
    visit: VisitTime | null;
    staffIds: string[] | null;
    anyStaff: (string[] | null)[];
  }> {
    const { locationId, services, startAt, timezone } = request;
    const requested = lineStaffRequest(
      services.map((service) => ({
        serviceId: service.id,
        stage: service.stage,
        clientShare: service.clientShare,
      })),
      request.requestedStaffId,
      request.staffAssignments,
      request.manualItems,
      request.onlineOnly ?? false,
    );
    const intervals = startAt
      ? this.intervals(services, startAt, request.customEndAt)
      : null;
    const anyStaff: (string[] | null)[] = services.map(() => null);
    // One snapshot prices the ranking and the quote, so they cannot disagree.
    const [candidates, book] = await Promise.all([
      Promise.all(
        services.map((_, index) =>
          this.itemCandidates(
            request,
            requested,
            index,
            intervals,
            anyStaff,
            tx,
          ),
        ),
      ),
      request.pricing.book(),
    ]);
    const staffIds = [
      ...new Set(candidates.flatMap((group) => group.map((staff) => staff.id))),
    ];
    const countByStaff = startAt
      ? await this.dayCounts(locationId, staffIds, startAt, timezone)
      : new Map<string, number>();
    this.pricing.assertPriceable(
      book,
      request.bundleId,
      services
        .filter((service) => !service.outsideBundle)
        .map((service) => service.id),
      services
        .filter((service) => service.outsideBundle)
        .map((service) => service.id),
    );
    // Surcharges and promotions look at the start of the visit, its earliest item, and reach
    // every item. A discount may depend on the staff member, so candidates rank by it.
    const visit = intervals
      ? visitTimeAt(
          new Date(
            Math.min(
              ...intervals.map((interval) => interval.startAt.getTime()),
            ),
          ),
          timezone,
        )
      : null;
    const ranking = await this.ranking(
      request,
      book,
      visit,
      intervals,
      staffIds,
      countByStaff,
    );
    return {
      book,
      intervals,
      visit,
      staffIds: request.oneStaffForAll
        ? this.oneStaffForAll(request, candidates, ranking)
        : this.teamPerItem(request, candidates, ranking),
      anyStaff,
    };
  }

  /**
   * Qualified staff of one item, with who is busy at its interval. Notes the "any staff"
   * candidates of the item in `anyStaff`.
   */
  private async itemCandidates(
    request: BookingTeamRequest,
    requested: readonly (string | null)[],
    index: number,
    intervals: { startAt: Date; endAt: Date }[] | null,
    anyStaff: (string[] | null)[],
    tx: Prisma.TransactionClient | undefined,
  ): Promise<Pick<StaffRankCandidate, 'id' | 'busy'>[]> {
    const { locationId, timezone } = request;
    const service = request.services[index];
    const requestedId = requested[index] ?? undefined;
    const qualified = await this.staffService.resolveStaffForService(
      locationId,
      service.id,
      requestedId,
      undefined,
      request.onlineOnly,
    );
    if (requestedId && qualified.length === 0) {
      throw new AppException(
        ErrorCode.BOOKING_STAFF_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    }
    anyStaff[index] = requestedId ? null : qualified.map((staff) => staff.id);
    if (!intervals)
      return qualified.map((staff) => ({ id: staff.id, busy: false }));
    const interval = intervals[index];
    // Under the locks the time is read in the booking transaction.
    const free = await this.calendar.filterAvailableStaff(
      locationId,
      qualified,
      interval.startAt,
      this.timing(request, index, interval),
      timezone,
      tx,
    );
    if (!request.allowConflicts)
      return free.map((staff) => ({ id: staff.id, busy: false }));
    const freeIds = new Set(free.map((staff) => staff.id));
    return qualified.map((staff) => ({
      id: staff.id,
      busy: !freeIds.has(staff.id),
    }));
  }

  private async ranking(
    request: BookingTeamRequest,
    book: PriceBook,
    visit: VisitTime | null,
    intervals: { startAt: Date; endAt: Date }[] | null,
    staffIds: string[],
    countByStaff: ReadonlyMap<string, number>,
  ): Promise<BookingStaffRanking> {
    const context = request.pricingContext ?? null;
    const lastAssigned =
      request.staffRule === AnyStaffRule.ROUND_ROBIN
        ? await this.staffLoad.lastAssignedAt(request.locationId, staffIds)
        : new Map<string, number>();
    return {
      price: (index, staffId) =>
        book.candidatePrice(
          request.services[index].id,
          staffId,
          request.services[index].outsideBundle ? null : request.bundleId,
          visit,
          context,
          intervals
            ? {
                span: lineSpan({
                  startAt: intervals[index].startAt,
                  serviceDuration: request.services[index].durationMinutes,
                }),
              }
            : { minutes: request.services[index].durationMinutes },
        ),
      rank: (group, priceOf, preferredStaffId) =>
        rankStaff(
          group.map((staff) => ({
            id: staff.id,
            busy: staff.busy,
            price: priceOf(staff.id),
            dayLoad: countByStaff.get(staff.id) ?? 0,
            lastAssignedAt: lastAssigned.get(staff.id) ?? null,
          })),
          request.staffRule,
          preferredStaffId,
        ),
    };
  }

  /** Who can take every item, ranked by the price of the whole visit. */
  private oneStaffForAll(
    request: BookingTeamRequest,
    candidates: Pick<StaffRankCandidate, 'id' | 'busy'>[][],
    { price, rank }: BookingStaffRanking,
  ): string[] | null {
    const { services } = request;
    const common = candidates[0]
      .filter((staff) =>
        candidates.every((group) =>
          group.some((other) => other.id === staff.id),
        ),
      )
      .map((staff) => ({
        id: staff.id,
        busy: candidates.some(
          (group) => group.find((other) => other.id === staff.id)?.busy,
        ),
      }));
    const [first] = rank(
      common,
      (staffId) =>
        services.reduce((sum, _, index) => sum + price(index, staffId), 0),
      request.preferredStaffId,
    );
    return first ? services.map(() => first) : null;
  }

  /** A staff member per item, the best ranked that make a complete team. */
  private teamPerItem(
    request: BookingTeamRequest,
    candidates: Pick<StaffRankCandidate, 'id' | 'busy'>[][],
    { price, rank }: BookingStaffRanking,
  ): string[] | null {
    const team = assignStaff(
      candidates.map((group, index) => ({
        itemId: String(index),
        stage: request.services[index].stage,
        staffIds: rank(
          group,
          (staffId) => price(index, staffId),
          request.preferredStaffIds?.[index] ?? request.preferredStaffId,
        ),
      })),
    );
    return team
      ? request.services.map((_, index) => team.get(String(index))!)
      : null;
  }

  /** Booking items of each staff member on the location day of the start. */
  private async dayCounts(
    locationId: string,
    staffIds: string[],
    startAt: Date,
    timezone: string,
  ): Promise<Map<string, number>> {
    if (staffIds.length === 0) return new Map();
    const dayStart = TimeUtils.localToUtc(
      `${TimeUtils.zonedDateStr(startAt, timezone)}T00:00:00`,
      timezone,
    );
    const counts = await this.db.bookingItem.groupBy({
      by: ['staffId'],
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        staffId: { in: staffIds },
        startAt: {
          gte: dayStart,
          lt: TimeUtils.addDaysInTz(dayStart, 1, timezone),
        },
      },
      _count: { id: true },
    });
    return new Map(counts.map((row) => [row.staffId, row._count.id]));
  }

  /**
   * Line intervals by stages (docs/booking-stages-api.md), each line with its whole buffer; a
   * custom end splits the visit.
   */
  private intervals(
    services: BookingLineSnapshot[],
    startAt: Date,
    customEndAt: Date | null,
  ): { startAt: Date; endAt: Date }[] {
    return stageIntervals(
      services.map((service) => ({
        stage: service.stage,
        serviceMinutes: service.durationMinutes,
        bufferMinutes: service.bufferMinutes,
      })),
      startAt,
      customEndAt,
    ).map(({ startAt: start, endAt }) => ({ startAt: start, endAt }));
  }

  /** What a line must fit: its service and buffer, or the whole custom interval. */
  private timing(
    request: BookingTeamRequest,
    index: number,
    interval: { startAt: Date; endAt: Date },
  ): LineTiming {
    const service = request.services[index];
    return request.customEndAt
      ? {
          serviceMinutes:
            (interval.endAt.getTime() - interval.startAt.getTime()) / 60_000,
          bufferMinutes: 0,
        }
      : {
          serviceMinutes: service.durationMinutes,
          bufferMinutes: service.bufferMinutes,
        };
  }

  /**
   * The lines at their staff (docs/resources-rental-tech.md, 5.1): the end is the service and the
   * buffer cut by the shift of the line's staff member. A custom time keeps its intervals, and an
   * hourly line then lasts its interval (a multiple of 5).
   */
  private async placedLines(
    request: BookingScheduleRequest,
    intervals: { startAt: Date; endAt: Date }[],
    staffIds: string[],
    tx: Prisma.TransactionClient | undefined,
  ): Promise<{ startAt: Date; endAt: Date; serviceDuration: number }[]> {
    const { services } = request;
    if (request.customEndAt)
      return intervals.map((interval, index) => ({
        ...interval,
        serviceDuration:
          services[index].durationMode === DurationMode.RANGE
            ? cabinetDuration(
                (interval.endAt.getTime() - interval.startAt.getTime()) /
                  60_000,
              )
            : services[index].durationMinutes,
      }));
    const ends = await this.calendar.lineEnds(
      request.locationId,
      services.map((service, index) => ({
        staffId: staffIds[index],
        startAt: intervals[index].startAt,
        serviceMinutes: service.durationMinutes,
        bufferMinutes: service.bufferMinutes,
      })),
      request.timezone,
      tx,
    );
    return services.map((service, index) => ({
      startAt: intervals[index].startAt,
      endAt: ends[index],
      serviceDuration: service.durationMinutes,
    }));
  }
}
