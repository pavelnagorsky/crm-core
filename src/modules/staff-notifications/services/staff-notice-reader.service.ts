import { Injectable } from '@nestjs/common';
import { BookingChannel, Location } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { BookingLatenessService } from '../../booking-lateness/services/booking-lateness.service.js';
import { BookingRequestPlace } from '../../bookings/interfaces/booking-request-place.interface.js';
import { BookingStaffNoticeRow } from '../../bookings/interfaces/booking-staff-notice-row.interface.js';
import { BookingCalendarReadService } from '../../bookings/services/read/booking-calendar-read.service.js';
import { BookingStaffNoticeReadService } from '../../bookings/services/read/booking-staff-notice-read.service.js';
import { StaffNoticeOwnTime } from '../interfaces/staff-notice-own-time.interface.js';
import { StaffNoticeCardBooking } from '../interfaces/staff-notice-card-booking.interface.js';
import { StaffNoticeBooking } from '../interfaces/staff-notice-booking.interface.js';
import { StaffNoticeReview } from '../interfaces/staff-notice-review.interface.js';
import { StaffNoticeTransfer } from '../interfaces/staff-notice-transfer.interface.js';

/**
 * Read-only view of reviews, staff accounts, stock documents, location brands and keys of Telegram
 * cards for staff notifications.
 * The subscriber needs a few columns of other domains as of the delivery of an event; this reads
 * them and never writes them, so the module depends on none of those modules.
 */
@Injectable()
export class StaffNoticeReader {
  constructor(
    private readonly db: DatabaseService,
    private readonly bookings: BookingStaffNoticeReadService,
    private readonly calendar: BookingCalendarReadService,
    private readonly lateness: BookingLatenessService,
  ) {}

  /** The staff card when `userId` is its own account; null for someone else's. */
  async ownTime(
    locationId: string,
    staffId: string,
    userId: string,
  ): Promise<StaffNoticeOwnTime | null> {
    const row = await this.db.staff.findFirst({
      where: { id: staffId, locationId, userId },
      select: { name: true, location: { select: { timezone: true } } },
    });
    return row && { staffName: row.name, timezone: row.location.timezone };
  }

  /** Visits of the staff member inside the stretch. */
  async visitsInside(
    locationId: string,
    staffId: string,
    startAt: Date,
    endAt: Date,
  ): Promise<number> {
    const { total } = await this.calendar.visitsOverlapping(locationId, [
      { staffId, startAt, endAt },
    ]);
    return total;
  }

  /** Deleted bookings too: a deleted booking is cancelled for its masters. */
  async booking(id: string): Promise<StaffNoticeBooking | null> {
    const row = await this.bookings.find(id);
    if (!row) return null;
    return noticeBooking(row);
  }

  /** Several at once in the order of `ids`; missing ones are left out. */
  async bookingList(ids: string[]): Promise<StaffNoticeBooking[]> {
    const rows = await this.bookings.findMany(ids);
    const found = new Map(rows.map((row) => [row.id, noticeBooking(row)]));
    return ids.flatMap((id) => found.get(id) ?? []);
  }

  /** One booking with the current state a live card shows. */
  async cardBooking(id: string): Promise<StaffNoticeCardBooking | null> {
    const row = await this.bookings.findCard(id);
    if (!row) return null;
    return {
      ...noticeBooking(row),
      version: row.version,
      clientId: row.clientId,
      notes: row.notes,
      phoneUnverified: row.phoneUnverified,
      cancelledBy: row.cancelledBy,
      cancellationReason: row.cancellationReason,
      groupSessionId: row.groupSessionId,
      clientPhone: row.clientPhone,
      internalNotes: row.internalNotes,
      total: row.total,
      steps: row.steps,
      late: await this.lateness.find(row),
    };
  }

  countRequests(
    places: BookingRequestPlace[],
    now: Date,
  ): Promise<Map<string, number>> {
    return this.bookings.countRequests(places, now);
  }

  clientIdOf(bookingId: string): Promise<string | null> {
    return this.bookings.clientIdOf(bookingId);
  }

  /** What the client wrote in a review; null when nothing or the review is gone. */
  async reviewForCard(
    id: string,
  ): Promise<{ text: string | null; unanswered: boolean } | null> {
    const row = await this.db.review.findUnique({
      where: { id },
      select: { text: true, replyText: true },
    });
    return (
      row && {
        text: row.text?.trim() || null,
        unanswered: row.replyText === null,
      }
    );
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

  /** Of these `dedupeKey`s the ones that already have a card. */
  async takenCardKeys(keys: string[]): Promise<Set<string>> {
    if (!keys.length) return new Set();
    const rows = await this.db.telegramCard.findMany({
      where: { dedupeKey: { in: keys } },
      select: { dedupeKey: true },
    });
    return new Set(rows.flatMap((row) => row.dedupeKey ?? []));
  }

  /** The location even when it is deleted: cards already in a chat still name it. */
  location(id: string): Promise<Location | null> {
    return this.db.location.findUnique({ where: { id } });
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

function noticeBooking(row: BookingStaffNoticeRow): StaffNoticeBooking {
  return {
    id: row.id,
    locationId: row.locationId,
    status: row.status,
    deleted: row.deletedAt !== null,
    viaBot: row.channel === BookingChannel.BOT,
    startAt: row.startAt,
    endAt: row.endAt,
    clientFirstName: row.clientFirstName,
    clientLastName: row.clientLastName,
    resourceTerm: row.resourceTerm,
    items: row.items.map((item) => ({
      staffId: item.staffId,
      staffName: item.staffName,
      staffKind: item.staffKind,
      staffUserId: item.staffUserId,
      serviceId: item.serviceId,
      serviceTitle: item.serviceTitle,
      stage: item.stage,
      people: item.people,
      serviceDuration: item.serviceDuration,
      hourly: item.hourly,
    })),
  };
}
