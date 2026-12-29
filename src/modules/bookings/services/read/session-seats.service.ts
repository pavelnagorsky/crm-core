import { Injectable } from '@nestjs/common';
import { GroupSession } from '@prisma/client';
import { isInTransaction } from '../../../../shared/database/transactions/transaction-context.js';
import { GroupSessionsFacade } from '../../../group-sessions/group-sessions.facade.js';
import { GroupSessionOccupancyService } from '../../../group-sessions/services/read/group-session-occupancy.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { SessionSeats } from '../../interfaces/session-seats.interface.js';
import { BookingOccupancyService } from './booking-occupancy.service.js';

const NOBODY = { entries: 0, seats: 0 };

/**
 * Seats of group sessions of one location (docs/companies-groups-tech.md, 6.2): two reads for any
 * number of sessions.
 */
@Injectable()
export class SessionSeatsReader {
  constructor(
    private readonly bookings: BookingOccupancyService,
    private readonly waitlists: GroupSessionOccupancyService,
    private readonly sessions: GroupSessionsFacade,
    private readonly locations: LocationService,
  ) {}

  async read(
    sessions: readonly GroupSession[],
    now = new Date(),
  ): Promise<Map<string, SessionSeats>> {
    if (sessions.length === 0) return new Map();
    const ids = sessions.map((session) => session.id);
    // A booking of a location closed meanwhile is still written: in a transaction the location is not checked again.
    const { waitlistCutoffMinutes } = isInTransaction()
      ? await this.locations.bookingWindowIn(sessions[0].locationId)
      : await this.locations.getBookingSettings(sessions[0].locationId);
    const taken = await this.bookings.sessionSeats(ids);
    const waiting = await this.waitlists.waiting(ids);
    return new Map(
      sessions.map((session) => {
        const seats = taken.get(session.id)?.seats ?? 0;
        const line = waiting.get(session.id) ?? NOBODY;
        return [
          session.id,
          {
            taken: seats,
            waiting: line,
            ...this.sessions.availability(
              session,
              { taken: seats, waiting: line.seats },
              waitlistCutoffMinutes,
              now,
            ),
          },
        ];
      }),
    );
  }
}
