import { Injectable } from '@nestjs/common';
import { BookingStatus, Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { AuditActorRole } from '../../../audit/enums/audit-actor-role.enum.js';
import { locationTerms } from '../../../location/terms/rules/location-terms.rules.js';
import { DatabaseService } from '../../../../database/database.service.js';
import { BookingRequestPlace } from '../../interfaces/booking-request-place.interface.js';
import { BookingStaffNoticeCardRow } from '../../interfaces/booking-staff-notice-card-row.interface.js';
import { BookingStaffNoticeRow } from '../../interfaces/booking-staff-notice-row.interface.js';
import {
  BOOKING_ITEM_HOURLY_SELECT,
  withHourly,
} from '../../utils/booking-item-hourly.js';

const NOTICE_SELECT = {
  id: true,
  locationId: true,
  status: true,
  channel: true,
  deletedAt: true,
  startAt: true,
  endAt: true,
  clientFirstName: true,
  clientLastName: true,
  location: {
    select: { businessType: true, personTerm: true, resourceTerm: true },
  },
  items: {
    select: {
      staffId: true,
      staffName: true,
      staffKind: true,
      serviceId: true,
      serviceTitle: true,
      stage: true,
      people: true,
      serviceDuration: true,
      ...BOOKING_ITEM_HOURLY_SELECT,
      staff: { select: { userId: true } },
    },
    orderBy: { sortOrder: 'asc' },
  },
} satisfies Prisma.BookingSelect;

type NoticeRow = Prisma.BookingGetPayload<{ select: typeof NOTICE_SELECT }>;

/** Read model of a booking for staff notifications. Read-only. */
@Injectable()
export class BookingStaffNoticeReadService {
  constructor(private readonly db: DatabaseService) {}

  /** Deleted bookings too: a deleted booking is cancelled for its masters. */
  async find(id: string): Promise<BookingStaffNoticeRow | null> {
    const row = await this.db.booking.findUnique({
      where: { id },
      select: NOTICE_SELECT,
    });
    return row && noticeRow(row);
  }

  /** The same of several bookings; missing ones are absent, the order is not kept. */
  async findMany(ids: string[]): Promise<BookingStaffNoticeRow[]> {
    if (!ids.length) return [];
    const rows = await this.db.booking.findMany({
      where: { id: { in: ids } },
      select: NOTICE_SELECT,
    });
    return rows.map(noticeRow);
  }

  /** Requests nobody has answered yet, by location; a location without them is absent. */
  async countRequests(
    places: BookingRequestPlace[],
    now: Date,
  ): Promise<Map<string, number>> {
    if (!places.length) return new Map();
    const rows = await this.db.booking.groupBy({
      by: ['locationId'],
      where: {
        status: BookingStatus.PENDING,
        deletedAt: null,
        startAt: { gt: now },
        OR: places.map(({ locationId, staffId }) => ({
          locationId,
          ...(staffId && { items: { some: { staffId } } }),
        })),
      },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.locationId, row._count._all]));
  }

  async clientIdOf(id: string): Promise<string | null> {
    const row = await this.db.booking.findUnique({
      where: { id },
      select: { clientId: true },
    });
    return row?.clientId ?? null;
  }

  /** One booking with the state a live card shows. */
  async findCard(id: string): Promise<BookingStaffNoticeCardRow | null> {
    const row = await this.db.booking.findUnique({
      where: { id },
      select: {
        ...NOTICE_SELECT,
        version: true,
        clientId: true,
        notes: true,
        phoneUnverified: true,
        cancelledBy: true,
        cancellationReason: true,
        groupSessionId: true,
        clientPhone: true,
        internalNotes: true,
        items: {
          ...NOTICE_SELECT.items,
          select: {
            ...NOTICE_SELECT.items.select,
            chargedPrice: true,
            customPrice: true,
          },
        },
        statusSteps: {
          select: {
            status: true,
            at: true,
            actorName: true,
            actorRole: true,
            automatic: true,
          },
          orderBy: [{ at: 'asc' }, { id: 'asc' }],
        },
      },
    });
    if (!row) return null;
    const { statusSteps, ...booking } = row;
    return {
      ...noticeRow(booking),
      version: row.version,
      clientId: row.clientId,
      notes: row.notes,
      phoneUnverified: row.phoneUnverified,
      cancelledBy: row.cancelledBy,
      cancellationReason: row.cancellationReason,
      groupSessionId: row.groupSessionId,
      clientPhone: row.clientPhone,
      internalNotes: row.internalNotes,
      total: row.items.reduce(
        (sum, item) => sum.plus(item.customPrice ?? item.chargedPrice),
        MoneyUtils.decimal(0),
      ),
      steps: statusSteps.map((step) => ({
        ...step,
        actorRole: step.actorRole as AuditActorRole,
      })),
    };
  }
}

function noticeRow(row: NoticeRow): BookingStaffNoticeRow {
  const { location, items, ...booking } = row;
  return {
    ...booking,
    resourceTerm: locationTerms(location).resource,
    items: items.map(({ staff, ...item }) => ({
      ...withHourly(item),
      staffUserId: staff.userId,
    })),
  };
}
