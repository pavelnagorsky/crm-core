import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/active-business.where.js';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';
import { SmsBooking } from '../interfaces/sms-booking.interface.js';
import { SMS_REMINDED_STATUSES } from '../rules/sms-reminder.rules.js';

const SMS_BOOKING_SELECT = {
  id: true,
  locationId: true,
  status: true,
  startAt: true,
  createdAt: true,
  clientPhone: true,
  clientFirstName: true,
  clientLastName: true,
  deletedAt: true,
  items: { select: { staffName: true }, orderBy: { sortOrder: 'asc' } },
} satisfies Prisma.BookingSelect;

const NOTICE_BOOKING_SELECT = {
  ...SMS_BOOKING_SELECT,
  endAt: true,
  clientEmail: true,
  notifyClient: true,
  cancellationReason: true,
  items: {
    select: {
      staffName: true,
      serviceTitle: true,
      customPrice: true,
      chargedPrice: true,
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
  async findForNotice(id: string): Promise<NoticeBooking | null> {
    const row = await this.db.booking.findFirst({
      where: { id, deletedAt: null, location: ACTIVE_LOCATION_WHERE },
      select: NOTICE_BOOKING_SELECT,
    });
    if (!row) return null;
    return {
      ...toSmsBooking(row),
      endAt: row.endAt,
      clientEmail: row.clientEmail,
      notifyClient: row.notifyClient,
      cancellationReason: row.cancellationReason,
      items: row.items,
    };
  }

  /** Bookings to remind (requests and confirmed) with a phone that start within (from, to]. */
  async remindable(
    locationId: string,
    from: Date,
    to: Date,
  ): Promise<SmsBooking[]> {
    const rows = await this.db.booking.findMany({
      where: {
        locationId,
        deletedAt: null,
        status: { in: [...SMS_REMINDED_STATUSES] },
        clientPhone: { not: null },
        startAt: { gt: from, lte: to },
      },
      select: SMS_BOOKING_SELECT,
    });
    return rows.filter((row) => row.clientPhone?.trim()).map(toSmsBooking);
  }
}

function toSmsBooking(row: SmsBookingRow): SmsBooking {
  return {
    id: row.id,
    locationId: row.locationId,
    status: row.status,
    startAt: row.startAt,
    createdAt: row.createdAt,
    clientPhone: row.clientPhone,
    clientFirstName: row.clientFirstName,
    clientLastName: row.clientLastName,
    staffNames: row.items.map((item) => item.staffName),
  };
}
