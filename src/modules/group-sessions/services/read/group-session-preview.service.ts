import { Injectable } from '@nestjs/common';
import { BookingOccupancyService } from '../../../bookings/services/read/booking-occupancy.service.js';
import { CalendarFacade } from '../../../calendar/calendar.facade.js';
import { LocationService } from '../../../location/services/location.service.js';
import { GroupSessionChangePreview } from '../../interfaces/group-session-change-preview.interface.js';
import { SessionChange } from '../../interfaces/session-change.interface.js';
import { GroupSessionEditPlanner } from '../write/group-session-edit-planner.service.js';
import { GroupSessionLocks } from '../write/group-session-locks.service.js';

/** What an edit or a cancellation will touch: the text of the confirmation (tech plan, 6.1). */
@Injectable()
export class GroupSessionPreviewService {
  constructor(
    private readonly locations: LocationService,
    private readonly locks: GroupSessionLocks,
    private readonly planner: GroupSessionEditPlanner,
    private readonly calendar: CalendarFacade,
    private readonly occupancy: BookingOccupancyService,
  ) {}

  async preview(
    locationId: string,
    sessionId: string,
    change: SessionChange,
    now = new Date(),
  ): Promise<GroupSessionChangePreview> {
    const { timezone } = await this.locations.getLocale(locationId);
    const rows = await this.locks.readScope(
      locationId,
      sessionId,
      change.scope,
      now,
    );
    const ids = rows.sessions.map((session) => session.id);
    const plan = await this.planner.plan(rows, change, timezone, now);
    const [taken, conflicts] = await Promise.all([
      this.occupancy.sessionSeats(ids),
      this.calendar.staffTimeConflicts(
        locationId,
        [...plan.changed.map(({ next }) => next), ...plan.added].map(
          ({ staffId, startAt, endAt }) => ({ staffId, startAt, endAt }),
        ),
        timezone,
        { excludeSessionIds: ids },
      ),
    ]);
    const sum = (field: 'bookings' | 'seats' | 'abonementBookings') =>
      [...taken.values()].reduce((total, item) => total + item[field], 0);
    return {
      timezone,
      sessions: rows.sessions.length,
      cancelled: plan.dropped.length,
      created: plan.added.length,
      bookings: sum('bookings'),
      seats: sum('seats'),
      abonementBookings: sum('abonementBookings'),
      conflicts,
    };
  }
}
