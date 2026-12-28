import { Injectable } from '@nestjs/common';
import { GroupSessionStatus, Prisma, StaffKind } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { clientVisitEnd } from '../../bookings/rules/client-visit-time.rules.js';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';
import { SmsBooking } from '../interfaces/sms-booking.interface.js';
import { performerNames } from '../../staff/rules/performer-lines.rules.js';
import { SMS_REMINDED_STATUSES } from '../rules/sms-reminder.rules.js';
import {
  BOOKING_ITEM_HOURLY_SELECT,
  isHourlyItem,
} from '../../bookings/utils/booking-item-hourly.js';

const SMS_BOOKING_SELECT = {
  id: true,
  locationId: true,
  status: true,
  startAt: true,
  createdAt: true,
  clientId: true,
  clientPhone: true,
  clientFirstName: true,
  clientLastName: true,
  deletedAt: true,
  cancellationReason: true,
  items: {
    select: { staffName: true, staffKind: true, serviceTitle: true },
    orderBy: { sortOrder: 'asc' },
  },
} satisfies Prisma.BookingSelect;

const NOTICE_BOOKING_SELECT = {
  ...SMS_BOOKING_SELECT,
  endAt: true,
  version: true,
  channel: true,
  clientEmail: true,
  notifyClient: true,
  groupSessionId: true,
  fromWaitlist: true,
  createdByUserId: true,
  groupSession: { select: { status: true } },
  items: {
    select: {
      staffId: true,
      staffName: true,
      staffKind: true,
      serviceTitle: true,
      stage: true,
      customPrice: true,
      chargedPrice: true,
      startAt: true,
      serviceDuration: true,
      people: true,
      abonementAccountId: true,
      ...BOOKING_ITEM_HOURLY_SELECT,
    },
    orderBy: { sortOrder: 'asc' },
  },
} satisfies Prisma.BookingSelect;

type SmsBookingRow = Prisma.BookingGetPayload<{
  select: typeof SMS_BOOKING_SELECT;
}>;

/**
 * Read-only view of bookings for SMS and emails. `bookings` imports this module (it calls the
 * facade), so the booking module cannot be injected here without a cycle; this reads the few
 * columns notifications need and never writes a booking.
 */
@Injectable()
export class SmsBookingReader {
  constructor(private readonly db: DatabaseService) {}

  /** Null for a deleted or unknown booking. */
  async find(id: string): Promise<SmsBooking | null> {
    const row = await this.db.booking.findUnique({
      where: { id },
      select: SMS_BOOKING_SELECT,
    });
    return row && !row.deletedAt ? toSmsBooking(row) : null;
  }

  /** The booking as it is now, for a notice; null when it or its location is deleted. */
  async findForNotice(
    id: string,
    db: Prisma.TransactionClient = this.db,
  ): Promise<NoticeBooking | null> {
    const row = await db.booking.findFirst({
      where: { id, deletedAt: null, location: ACTIVE_LOCATION_WHERE },
      select: NOTICE_BOOKING_SELECT,
    });
    if (!row) return null;
    return {
      ...toSmsBooking(row),
      endAt: clientVisitEnd(row),
      version: row.version,
      channel: row.channel,
      clientEmail: row.clientEmail,
      notifyClient: row.notifyClient,
      groupSessionId: row.groupSessionId,
      fromWaitlist: row.fromWaitlist,
      createdByUserId: row.createdByUserId,
      sessionCancelled:
        row.groupSession?.status === GroupSessionStatus.CANCELLED,
      byAbonement: row.items.some(({ abonementAccountId }) =>
        Boolean(abonementAccountId),
      ),
      items: row.items.map((item) => ({
        staffId: item.staffId,
        staffName: item.staffName,
        staffKind: item.staffKind,
        serviceTitle: item.serviceTitle,
        stage: item.stage,
        people: item.people,
        serviceDuration: item.serviceDuration,
        hourly: isHourlyItem(item),
        customPrice: item.customPrice,
        chargedPrice: item.chargedPrice,
      })),
    };
  }

  /** The booking as it is now, for a reminder; null when it or its location is deleted. */
  async findForReminder(
    id: string,
    db: Prisma.TransactionClient = this.db,
  ): Promise<SmsBooking | null> {
    const row = await db.booking.findFirst({
      where: { id, deletedAt: null, location: ACTIVE_LOCATION_WHERE },
      select: SMS_BOOKING_SELECT,
    });
    return row ? toSmsBooking(row) : null;
  }

  /**
   * Ids (ascending, after the given id) of the bookings of a location whose reminder row may change: the
   * future ones that get reminders and those that have a row.
   */
  async reminderCandidateIds(
    locationId: string,
    now: Date,
    after: string | undefined,
    take: number,
  ): Promise<string[]> {
    const rows = await this.db.booking.findMany({
      where: {
        locationId,
        deletedAt: null,
        ...(after ? { id: { gt: after } } : {}),
        OR: [
          {
            status: { in: [...SMS_REMINDED_STATUSES] },
            startAt: { gt: now },
          },
          { reminder: { isNot: null } },
        ],
      },
      select: { id: true },
      orderBy: { id: 'asc' },
      take,
    });
    return rows.map((row) => row.id);
  }
}

function toSmsBooking(row: SmsBookingRow): SmsBooking {
  return {
    id: row.id,
    locationId: row.locationId,
    status: row.status,
    startAt: row.startAt,
    createdAt: row.createdAt,
    clientId: row.clientId,
    clientPhone: row.clientPhone,
    clientFirstName: row.clientFirstName,
    clientLastName: row.clientLastName,
    staffNames: performerNames(row.items, StaffKind.PERSON),
    serviceTitle: row.items[0]?.serviceTitle ?? '',
    cancellationReason: row.cancellationReason,
  };
}
