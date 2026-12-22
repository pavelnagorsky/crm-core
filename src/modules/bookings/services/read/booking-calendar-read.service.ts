import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { LocationService } from '../../../location/services/location.service.js';
import { TermForms } from '../../../location/terms/interfaces/term-forms.interface.js';
import { groupLinesForText } from '../../rules/booking-lines-text.rules.js';
import { DatabaseService } from '../../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { ClientNotificationsFacade } from '../../../client-notifications/client-notifications.facade.js';
import { CalendarBookingView } from '../../../calendar/interfaces/calendar-booking-view.interface.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { BookingChannel } from '../../enums/booking-channel.enum.js';
import { OCCUPYING_BOOKING_STATUSES } from '../../rules/booking-occupancy.rules.js';
import { BLOCK_CONFLICTS_MAX_ITEMS } from '../../../calendar/constants/block-conflicts.constants.js';
import { BlockConflictView } from '../../../calendar/interfaces/block-conflict-view.interface.js';
import { BlockVisitConflicts } from '../../../calendar/interfaces/block-visit-conflicts.interface.js';
import { BlockInterval } from '../../../calendar/interfaces/block-interval.interface.js';
import { BULK_BOOKINGS_MAX } from '../../constants/bulk-bookings.constants.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { PaymentStatus } from '../../../payments/enums/payment-status.enum.js';
import { paymentStatusOf } from '../../../payments/rules/payment-state.rules.js';
import { BookingPaymentReadService } from './booking-payment-read.service.js';
import {
  BOOKING_ITEM_HOURLY_SELECT,
  isHourlyItem,
  withHourly,
} from '../../utils/booking-item-hourly.js';

const CALENDAR_VISIBLE_STATUSES: ReadonlySet<string> = new Set([
  BookingStatus.PENDING,
  BookingStatus.CONFIRMED,
  BookingStatus.COMPLETED,
  BookingStatus.NO_SHOW,
]);

const calendarItemSelect = {
  id: true,
  staffId: true,
  staffName: true,
  staffKind: true,
  serviceTitle: true,
  stage: true,
  people: true,
  serviceDuration: true,
  ...BOOKING_ITEM_HOURLY_SELECT,
  sortOrder: true,
  chargedPrice: true,
  customPrice: true,
  abonementCounterId: true,
  startAt: true,
  endAt: true,
  booking: {
    select: {
      id: true,
      number: true,
      version: true,
      status: true,
      channel: true,
      notes: true,
      partySize: true,
      clientFirstName: true,
      clientLastName: true,
      clientPhone: true,
      acquiredClient: { select: { id: true } },
    },
  },
} satisfies Prisma.BookingItemSelect;

type CalendarItemRow = Prisma.BookingItemGetPayload<{
  select: typeof calendarItemSelect;
}>;

@Injectable()
export class BookingCalendarReadService {
  constructor(
    private readonly db: DatabaseService,
    private readonly payments: BookingPaymentReadService,
    private readonly clientNotifications: ClientNotificationsFacade,
    private readonly locations: LocationService,
  ) {}

  async listForCalendar(
    locationId: string,
    rangeStart: Date,
    rangeEnd: Date,
    staffIds?: string[],
  ): Promise<CalendarBookingView[]> {
    const rows = await this.db.bookingItem.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        startAt: { lt: rangeEnd },
        endAt: { gt: rangeStart },
        ...(staffIds?.length ? { staffId: { in: staffIds } } : {}),
        // Participants are on the card of their session.
        booking: { deletedAt: null, groupSessionId: null },
      },
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
      select: calendarItemSelect,
    });

    const visible = rows.filter((row) =>
      CALENDAR_VISIBLE_STATUSES.has(row.booking.status),
    );
    const bookingIds = [...new Set(visible.map((row) => row.booking.id))];
    const [statuses, sms, terms] = await Promise.all([
      this.paymentStatuses(bookingIds),
      bookingIds.length
        ? this.clientNotifications.smsSummary(bookingIds)
        : new Map<string, { problem: boolean }>(),
      this.locations.getTerms(locationId),
    ]);
    const smsProblems = new Set(
      [...sms].flatMap(([bookingId, summary]) =>
        summary.problem ? [bookingId] : [],
      ),
    );
    return this.toViews(visible, statuses, smsProblems, terms.resource);
  }

  /**
   * Visits that hold time inside the given stretches of a block (C1): one row per visit and staff
   * member, by start time, the first `BLOCK_CONFLICTS_MAX_ITEMS`. A stretch without a staff member
   * is the whole location.
   */
  async visitsOverlapping(
    locationId: string,
    intervals: readonly BlockInterval[],
  ): Promise<BlockVisitConflicts> {
    if (intervals.length === 0) return { items: [], total: 0, bookingIds: [] };
    const rows = await this.db.bookingItem.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        booking: {
          deletedAt: null,
          groupSessionId: null,
          status: { in: [...OCCUPYING_BOOKING_STATUSES] },
        },
        OR: intervals.map((interval) => ({
          startAt: { lt: interval.endAt },
          endAt: { gt: interval.startAt },
          ...(interval.staffId ? { staffId: interval.staffId } : {}),
        })),
      },
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
      select: {
        staffId: true,
        staffName: true,
        startAt: true,
        endAt: true,
        booking: {
          select: {
            id: true,
            number: true,
            clientFirstName: true,
            clientLastName: true,
          },
        },
      },
    });
    const byVisitStaff = new Map<string, BlockConflictView>();
    for (const row of rows) {
      const key = `${row.booking.id}:${row.staffId}`;
      const current = byVisitStaff.get(key);
      if (current) {
        if (row.startAt < current.startAt) current.startAt = row.startAt;
        if (row.endAt > current.endAt) current.endAt = row.endAt;
        continue;
      }
      byVisitStaff.set(key, {
        bookingId: row.booking.id,
        number: row.booking.number,
        startAt: row.startAt,
        endAt: row.endAt,
        clientName: [row.booking.clientFirstName, row.booking.clientLastName]
          .map((part) => part.trim())
          .filter(Boolean)
          .join(' '),
        staffId: row.staffId,
        staffName: row.staffName,
      });
    }
    const conflicts = [...byVisitStaff.values()].sort(
      (left, right) =>
        left.startAt.getTime() - right.startAt.getTime() ||
        left.bookingId.localeCompare(right.bookingId),
    );
    return {
      items: conflicts.slice(0, BLOCK_CONFLICTS_MAX_ITEMS),
      total: conflicts.length,
      bookingIds: [
        ...new Set(conflicts.map((conflict) => conflict.bookingId)),
      ].slice(0, BULK_BOOKINGS_MAX),
    };
  }

  async resolveForReschedule(
    locationId: string,
    bookingId: string,
    participantStaffId?: string,
  ): Promise<BookingWithItems> {
    const booking = await this.db.booking.findFirst({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        id: bookingId,
        locationId,
        deletedAt: null,
        ...(participantStaffId
          ? { items: { some: { staffId: participantStaffId } } }
          : {}),
      },
      include: {
        acquiredClient: { select: { id: true } },
        items: {
          orderBy: { sortOrder: 'asc' },
          include: BOOKING_ITEM_HOURLY_SELECT,
        },
      },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    return booking;
  }

  /**
   * Payment status per booking. Services are due by all items of a booking, not only the
   * ones inside the window, so the bookings are read whole.
   */
  private async paymentStatuses(
    bookingIds: string[],
  ): Promise<Map<string, PaymentStatus>> {
    if (bookingIds.length === 0) return new Map();
    const bookings = await this.db.booking.findMany({
      where: { id: { in: bookingIds } },
      select: {
        id: true,
        locationId: true,
        startAt: true,
        status: true,
        deletedAt: true,
        items: { select: { chargedPrice: true, customPrice: true } },
      },
    });
    const summaries = await this.payments.summaries(bookings);
    return new Map(
      [...summaries.values()].map((summary) => [
        summary.bookingId,
        paymentStatusOf(summary.amountDue, summary.totals, summary.tracked),
      ]),
    );
  }

  private toViews(
    rows: CalendarItemRow[],
    statuses: Map<string, PaymentStatus>,
    smsProblems: ReadonlySet<string>,
    resourceTerm: TermForms,
  ): CalendarBookingView[] {
    const clusters = this.clusters(rows);
    const bookingCount = new Map<string, number>();
    const staffCount = new Map<string, number>();
    for (const cluster of clusters) {
      const bookingId = cluster[0].booking.id;
      const staffKey = `${bookingId}\0${cluster[0].staffId}`;
      bookingCount.set(bookingId, (bookingCount.get(bookingId) ?? 0) + 1);
      staffCount.set(staffKey, (staffCount.get(staffKey) ?? 0) + 1);
    }

    const staffIndex = new Map<string, number>();
    return clusters.map((cluster) => {
      const bookingId = cluster[0].booking.id;
      const staffId = cluster[0].staffId;
      const staffKey = `${bookingId}\0${staffId}`;
      const index = staffIndex.get(staffKey) ?? 0;
      staffIndex.set(staffKey, index + 1);
      return this.toView(
        cluster,
        statuses.get(bookingId) ?? PaymentStatus.NOT_REQUIRED,
        smsProblems.has(bookingId),
        this.cardId(
          bookingId,
          staffId,
          bookingCount.get(bookingId) ?? 1,
          staffCount.get(staffKey) ?? 1,
          index,
        ),
        resourceTerm,
      );
    });
  }

  private clusters(rows: CalendarItemRow[]): CalendarItemRow[][] {
    const byStaff = new Map<string, CalendarItemRow[]>();
    for (const row of rows) {
      const key = `${row.booking.id}\0${row.staffId}`;
      const group = byStaff.get(key);
      if (group) group.push(row);
      else byStaff.set(key, [row]);
    }

    const clusters: CalendarItemRow[][] = [];
    for (const group of byStaff.values()) {
      group.sort(
        (left, right) =>
          left.startAt.getTime() - right.startAt.getTime() ||
          left.id.localeCompare(right.id),
      );
      let current: CalendarItemRow[] = [];
      for (const row of group) {
        const previous = current[current.length - 1];
        if (previous && row.startAt.getTime() > previous.endAt.getTime()) {
          clusters.push(current);
          current = [];
        }
        current.push(row);
      }
      if (current.length > 0) clusters.push(current);
    }

    return clusters.sort(
      (left, right) => left[0].startAt.getTime() - right[0].startAt.getTime(),
    );
  }

  private cardId(
    bookingId: string,
    staffId: string,
    bookingClusters: number,
    staffClusters: number,
    staffIndex: number,
  ): string {
    if (bookingClusters === 1) return bookingId;
    if (staffClusters === 1) return `${bookingId}:${staffId}`;
    return `${bookingId}:${staffId}:${staffIndex}`;
  }

  /** The card's last line by end when it is hourly, else null. */
  private hourlyItemId(rows: CalendarItemRow[]): string | null {
    const last = rows.reduce((latest, row) =>
      row.endAt > latest.endAt ? row : latest,
    );
    return isHourlyItem(last) ? last.id : null;
  }

  private toView(
    rows: CalendarItemRow[],
    paymentStatus: PaymentStatus,
    smsProblem: boolean,
    id: string,
    resourceTerm: TermForms,
  ): CalendarBookingView {
    const ordered = [...rows].sort(
      (left, right) =>
        left.sortOrder - right.sortOrder ||
        left.startAt.getTime() - right.startAt.getTime() ||
        left.id.localeCompare(right.id),
    );
    const price = ordered.reduce(
      (sum, row) => sum.plus(row.customPrice ?? row.chargedPrice),
      MoneyUtils.decimal(0),
    );
    return {
      id,
      entityId: ordered[0].booking.id,
      number: ordered[0].booking.number,
      version: ordered[0].booking.version,
      status: ordered[0].booking.status,
      paymentStatus,
      clientName: [
        ordered[0].booking.clientFirstName,
        ordered[0].booking.clientLastName,
      ]
        .map((part) => part.trim())
        .filter(Boolean)
        .join(' '),
      clientPhone: ordered[0].booking.clientPhone,
      isNewClient: Boolean(ordered[0].booking.acquiredClient),
      hasClientComment: Boolean(ordered[0].booking.notes?.trim()),
      isOnline: ordered[0].booking.channel !== BookingChannel.MANUAL,
      smsProblem,
      staffId: ordered[0].staffId,
      staffName:
        ordered.map((row) => row.staffName.trim()).find((name) => name) ?? '',
      // «Сауна · 2 ч · 6 человек»: the lines of this card as notices name them.
      serviceLines: groupLinesForText(ordered.map(withHourly), resourceTerm),
      hourlyItemId: this.hourlyItemId(ordered),
      hasAbonement: ordered.some((row) => Boolean(row.abonementCounterId)),
      partySize: ordered[0].booking.partySize,
      price: MoneyUtils.format(price),
      startAt: ordered.reduce(
        (min, row) => (row.startAt < min ? row.startAt : min),
        ordered[0].startAt,
      ),
      endAt: ordered.reduce(
        (max, row) => (row.endAt > max ? row.endAt : max),
        ordered[0].endAt,
      ),
    };
  }
}
