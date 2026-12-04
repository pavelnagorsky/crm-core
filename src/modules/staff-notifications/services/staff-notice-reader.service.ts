import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { StaffNoticeBooking } from '../interfaces/staff-notice-booking.interface.js';
import { StaffNoticeReview } from '../interfaces/staff-notice-review.interface.js';
import { StaffNoticeTransfer } from '../interfaces/staff-notice-transfer.interface.js';

const BOOKING_SELECT = {
  id: true,
  locationId: true,
  status: true,
  deletedAt: true,
  startAt: true,
  endAt: true,
  clientFirstName: true,
  clientLastName: true,
  items: {
    select: {
      staffId: true,
      staffName: true,
      serviceId: true,
      serviceTitle: true,
      staff: { select: { userId: true } },
    },
    orderBy: { sortOrder: 'asc' },
  },
} satisfies Prisma.BookingSelect;

/**
 * Read-only view of bookings, reviews, staff accounts, stock documents and location brands for
 * staff notifications.
 * The subscriber needs a few columns of other domains as of the delivery of an event; this reads
 * them and never writes them, so the module depends on none of those modules.
 */
@Injectable()
export class StaffNoticeReader {
  constructor(private readonly db: DatabaseService) {}

  /** Deleted bookings too: a deleted booking is cancelled for its masters. */
  async booking(id: string): Promise<StaffNoticeBooking | null> {
    const row = await this.db.booking.findUnique({
      where: { id },
      select: BOOKING_SELECT,
    });
    if (!row) return null;
    return {
      id: row.id,
      locationId: row.locationId,
      status: row.status,
      deleted: row.deletedAt !== null,
      startAt: row.startAt,
      endAt: row.endAt,
      clientFirstName: row.clientFirstName,
      clientLastName: row.clientLastName,
      items: row.items.map((item) => ({
        staffId: item.staffId,
        staffName: item.staffName,
        staffUserId: item.staff.userId,
        serviceId: item.serviceId,
        serviceTitle: item.serviceTitle,
      })),
    };
  }

  /** Accounts of the staff members of the location; staff without one add nobody. */
  async staffUserIds(
    locationId: string,
    staffIds: string[],
  ): Promise<string[]> {
    if (!staffIds.length) return [];
    const rows = await this.db.staff.findMany({
      where: { locationId, id: { in: staffIds }, userId: { not: null } },
      select: { userId: true },
    });
    return [...new Set(rows.flatMap((row) => row.userId ?? []))];
  }

  async review(id: string): Promise<StaffNoticeReview | null> {
    const row = await this.db.review.findUnique({
      where: { id },
      select: {
        id: true,
        locationId: true,
        bookingId: true,
        rating: true,
        authorFirstName: true,
        authorLastName: true,
        importKey: true,
        importBatchId: true,
        staff: { select: { staffId: true } },
      },
    });
    if (!row) return null;
    return {
      id: row.id,
      locationId: row.locationId,
      bookingId: row.bookingId,
      rating: row.rating,
      authorFirstName: row.authorFirstName,
      authorLastName: row.authorLastName,
      staffIds: row.staff.map((staff) => staff.staffId),
      imported: row.importKey !== null || row.importBatchId !== null,
    };
  }

  /** A transfer document with the name of the location it came from; null when it is gone. */
  async transfer(id: string): Promise<StaffNoticeTransfer | null> {
    const row = await this.db.inventoryDocument.findUnique({
      where: { id },
      select: {
        id: true,
        location: { select: { name: true } },
        items: { select: { productId: true } },
      },
    });
    if (!row) return null;
    return {
      id: row.id,
      sourceLocationName: row.location.name,
      productCount: new Set(row.items.map((item) => item.productId)).size,
    };
  }

  /** Brand of each location, deleted locations too; unknown ids are absent. */
  async locationBrands(locationIds: string[]): Promise<Map<string, string>> {
    if (!locationIds.length) return new Map();
    const rows = await this.db.location.findMany({
      where: { id: { in: [...new Set(locationIds)] } },
      select: { id: true, brandId: true },
    });
    return new Map(rows.map((row) => [row.id, row.brandId]));
  }
}
