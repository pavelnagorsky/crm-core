import { Injectable } from '@nestjs/common';
import { GroupSession, Prisma } from '@prisma/client';
import { GroupSessionsFacade } from '../../../group-sessions/group-sessions.facade.js';
import { GroupSessionOccupancyService } from '../../../group-sessions/services/read/group-session-occupancy.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { SessionSeats } from '../../interfaces/session-seats.interface.js';
import { BookingOccupancyService } from './booking-occupancy.service.js';

const NOBODY = { entries: 0, seats: 0 };

/**
 * Seats of group sessions of one location (docs/companies-groups-tech.md, 6.2): two reads for any
 * number of sessions. Pass `tx` under the lock of the sessions.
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
    tx?: Prisma.TransactionClient,
    now = new Date(),
  ): Promise<Map<string, SessionSeats>> {
    if (sessions.length === 0) return new Map();
    const ids = sessions.map((session) => session.id);
    // In a transaction the cutoff is read in it: no second connection while rows are locked.
    const { waitlistCutoffMinutes } = tx
      ? await this.locations.bookingWindowIn(tx, sessions[0].locationId)
      : await this.locations.getBookingSettings(sessions[0].locationId);
    const taken = await this.bookings.sessionSeats(ids, tx);
    const waiting = await this.waitlists.waiting(ids, tx);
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
