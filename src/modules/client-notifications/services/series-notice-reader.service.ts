import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/active-business.where.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { SeriesNotice } from '../interfaces/series-notice.interface.js';
import { SeriesNoticeClient } from '../interfaces/series-notice-client.interface.js';

/**
 * Read-only view of a group series and its clients for the messages about it, as `SmsBookingReader`
 * for bookings: bookings and group sessions stand above this module.
 */
@Injectable()
export class SeriesNoticeReader {
  constructor(private readonly db: DatabaseService) {}

  /** The series as it is now; null for an unknown one or one of a deleted location. */
  async series(
    id: string,
  ): Promise<Omit<SeriesNotice, 'kind' | 'fromStartAt' | 'reason'> | null> {
    const row = await this.db.groupSeries.findFirst({
      where: { id, location: ACTIVE_LOCATION_WHERE },
      select: {
        locationId: true,
        weekdays: true,
        startMinute: true,
        endsOn: true,
        service: { select: { title: true } },
        staff: { select: { name: true } },
      },
    });
    if (!row) return null;
    return {
      locationId: row.locationId,
      serviceTitle: row.service.title,
      staffName: row.staff.name,
      weekdays: row.weekdays,
      time: TimeUtils.minutesToHHmm(row.startMinute),
      endsOn: row.endsOn ? TimeUtils.dateOnlyStr(row.endsOn) : null,
    };
  }

  client(id: string): Promise<SeriesNoticeClient | null> {
    return this.db.client.findUnique({
      where: { id },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        phone: true,
        email: true,
      },
    });
  }

  /** Some booking of the client in the series ahead was made with «Уведомить клиента». */
  async wantsNotices(
    seriesId: string,
    clientId: string,
    now: Date,
  ): Promise<boolean> {
    const booking = await this.db.booking.findFirst({
      where: {
        clientId,
        deletedAt: null,
        notifyClient: true,
        startAt: { gt: now },
        groupSession: { seriesId },
      },
      select: { id: true },
    });
    return booking !== null;
  }
}
