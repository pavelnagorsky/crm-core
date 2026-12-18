import { Injectable } from '@nestjs/common';
import { DurationMode } from '@prisma/client';
import { locationTerms } from '../../../location/terms/rules/location-terms.rules.js';
import { DatabaseService } from '../../../../database/database.service.js';
import { BookingStaffNoticeRow } from '../../interfaces/booking-staff-notice-row.interface.js';

/** Read model of a booking for staff notifications. Read-only. */
@Injectable()
export class BookingStaffNoticeReadService {
  constructor(private readonly db: DatabaseService) {}

  /** Deleted bookings too: a deleted booking is cancelled for its masters. */
  async find(id: string): Promise<BookingStaffNoticeRow | null> {
    const row = await this.db.booking.findUnique({
      where: { id },
      select: {
        id: true,
        locationId: true,
        status: true,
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
            service: { select: { durationMode: true } },
            staff: { select: { userId: true } },
          },
          orderBy: { sortOrder: 'asc' },
        },
      },
    });
    if (!row) return null;
    const { location, ...booking } = row;
    return {
      ...booking,
      resourceTerm: locationTerms(location).resource,
      items: row.items.map(({ staff, service, ...item }) => ({
        ...item,
        hourly: service.durationMode === DurationMode.RANGE,
        staffUserId: staff.userId,
      })),
    };
  }
}
