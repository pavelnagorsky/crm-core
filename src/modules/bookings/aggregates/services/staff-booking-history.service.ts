import { Injectable } from '@nestjs/common';
import { BookingStatus } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../../shared/database/fragments/active-business.where.js';

/** What a staff member has in the visit journal: for the deactivation and deletion hints. */
@Injectable()
export class StaffBookingHistoryService {
  constructor(private readonly db: DatabaseService) {}

  /** Visits from `from` on that still go on (waiting or confirmed) with a service of the member. */
  countFuture(staffId: string, from: Date): Promise<number> {
    return this.db.booking.count({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
        startAt: { gte: from },
        items: { some: { staffId } },
      },
    });
  }

  /** The member has a service in any visit, whatever its state: the card cannot be deleted. */
  async hasHistory(staffId: string): Promise<boolean> {
    return (await this.db.bookingItem.count({ where: { staffId }, take: 1 })) > 0;
  }
}
