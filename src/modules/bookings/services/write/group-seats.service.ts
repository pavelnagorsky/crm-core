import { HttpStatus, Injectable } from '@nestjs/common';
import { GroupSession, GroupSessionStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import {
  isInTransaction,
  requireTransaction,
} from '../../../../shared/database/transactions/transaction-context.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { GroupSessionsFacade } from '../../../group-sessions/group-sessions.facade.js';
import { GroupWaitlistFacade } from '../../../group-sessions/group-waitlist.facade.js';
import { LocationService } from '../../../location/services/location.service.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { SeatsClaim } from '../../interfaces/seats-claim.interface.js';
import { WaitlistSeat } from '../../interfaces/waitlist-seat.interface.js';
import {
  isSameVisit,
  isSessionOpenOnline,
  sessionMinutes,
} from '../../rules/group-participant.rules.js';
import { BookingOccupancyService } from '../read/booking-occupancy.service.js';
import { SessionSeatsReader } from '../read/session-seats.service.js';

/**
 * Seats of group sessions in booking writes (docs/companies-groups-tech.md, 6.2): a session is
 * locked after the abonements and before the booking row, its seats are counted under the lock.
 */
@Injectable()
export class GroupSeatsService {
  constructor(
    private readonly sessions: GroupSessionsFacade,
    private readonly occupancy: BookingOccupancyService,
    private readonly seatsReader: SessionSeatsReader,
    private readonly waitlists: GroupWaitlistFacade,
    private readonly locations: LocationService,
    private readonly staff: StaffService,
    private readonly db: DatabaseService,
  ) {}

  /** Locks a session as it is now. */
  async lock(sessionId: string): Promise<GroupSession> {
    const [session] = await this.sessions.lockForSeats([sessionId]);
    if (!session) throw this.changed();
    return session;
  }

  /**
   * Locks the session a booking was prepared for, with `alsoLocked` in one pass: 409
   * GROUP_SESSION_CONCURRENT_UPDATE when its service, time or staff member is not the prepared one.
   */
  async lockPrepared(
    prepared: GroupSession,
    alsoLocked: readonly string[] = [],
  ): Promise<GroupSession> {
    const locked = await this.sessions.lockForSeats([
      ...new Set([prepared.id, ...alsoLocked]),
    ]);
    const session = locked.find((item) => item.id === prepared.id);
    if (!session || !isSameVisit(session, prepared)) throw this.changed();
    return session;
  }

  /**
   * 409 GROUP_SESSION_CLOSED: cancelled, or for a guest not open online any more. Inside a
   * transaction the location is not checked again, only the window.
   */
  async assertOpen(session: GroupSession, online: boolean): Promise<void> {
    const open = online
      ? isSessionOpenOnline(
          session,
          isInTransaction()
            ? await this.locations.bookingWindowIn(session.locationId)
            : await this.locations.getBookingSettings(session.locationId),
          new Date(),
        )
      : session.status === GroupSessionStatus.SCHEDULED;
    if (!open)
      throw new AppException(
        ErrorCode.GROUP_SESSION_CLOSED,
        HttpStatus.CONFLICT,
      );
  }

  /** 409 GROUP_SESSION_FULL { seats, taken, heldForWaitlist } when the locked session has no room for the claim. */
  async assertRoom(session: GroupSession, claim: SeatsClaim): Promise<void> {
    if (claim.allowOverbook || claim.seats <= claim.held) return;
    const seats = (await this.seatsReader.read([session])).get(session.id)!;
    const room = claim.fromWaitlist ? seats.free : seats.seatsLeft;
    if (claim.seats - claim.held > room)
      throw new AppException(
        ErrorCode.GROUP_SESSION_FULL,
        HttpStatus.CONFLICT,
        {
          seats: session.seats,
          taken: seats.taken,
          heldForWaitlist: seats.heldForWaitlist,
        },
      );
  }

  /**
   * The guest of the waitlist may get the seats now: still waiting; for the system also the first
   * in line before the cutoff (409 WAITLIST_CLOSED, WAITLIST_ENTRY_CLOSED); for staff before the
   * session starts. Under the lock of the session.
   */
  async holdWaitlistTurn(
    session: GroupSession,
    { entry, inTurn }: WaitlistSeat,
  ): Promise<void> {
    await this.waitlists.assertWaiting(entry.id);
    const now = new Date();
    if (!inTurn) {
      if (session.startAt <= now)
        throw new AppException(
          ErrorCode.GROUP_SESSION_CLOSED,
          HttpStatus.CONFLICT,
        );
      return;
    }
    const { waitlistCutoffMinutes } = await this.locations.bookingWindowIn(
      session.locationId,
    );
    if (!this.waitlists.isOpen(session, waitlistCutoffMinutes, now))
      throw new AppException(ErrorCode.WAITLIST_CLOSED, HttpStatus.CONFLICT);
    const first = await this.waitlists.first(session.id);
    if (first?.id !== entry.id)
      throw new AppException(
        ErrorCode.WAITLIST_ENTRY_CLOSED,
        HttpStatus.CONFLICT,
      );
  }

  /** The guest got the booking: off the line in the same transaction. */
  leaveWaitlist(seat: WaitlistSeat, bookingId: string): Promise<void> {
    return this.waitlists.enrolled(seat.entry.id, bookingId);
  }

  hasClient(sessionId: string, clientId: string): Promise<boolean> {
    return this.occupancy.hasSessionClient(sessionId, clientId);
  }

  /** One client - one active booking in a session: 409 BOOKING_GROUP_CLIENT_EXISTS. */
  async assertClientFree(
    sessionId: string,
    clientId: string | null,
    exceptBookingId?: string,
  ): Promise<void> {
    if (
      clientId !== null &&
      (await this.occupancy.hasSessionClient(
        sessionId,
        clientId,
        exceptBookingId,
      ))
    )
      throw new AppException(
        ErrorCode.BOOKING_GROUP_CLIENT_EXISTS,
        HttpStatus.CONFLICT,
      );
  }

  /**
   * A cancelled participant comes back: the session is locked, still scheduled, has the seats
   * and not the same client. The caller then locks the booking and writes `placeLine`.
   */
  async holdRestored(
    booking: BookingWithItems & { groupSessionId: string },
    allowOverbook: boolean,
  ): Promise<GroupSession> {
    const session = await this.lock(booking.groupSessionId);
    await this.assertOpen(session, false);
    await this.assertClientFree(session.id, booking.clientId, booking.id);
    await this.assertRoom(session, {
      seats: booking.partySize,
      held: 0,
      allowOverbook,
    });
    return session;
  }

  /** The line of a participant with the time and the staff member of the session, in memory. */
  async lineAt(
    items: BookingWithItems['items'],
    session: GroupSession,
  ): Promise<BookingWithItems['items']> {
    const { name, kind } = await this.staff.findById(session.staffId);
    return items.map((item) => ({
      ...item,
      startAt: session.startAt,
      endAt: session.endAt,
      serviceDuration: sessionMinutes(session),
      staffId: session.staffId,
      staffName: name,
      staffKind: kind,
    }));
  }

  /** Stores the line of `lineAt`; returns the booking fields that follow the session. */
  async placeLine(
    bookingId: string,
    items: BookingWithItems['items'],
    session: GroupSession,
  ): Promise<Prisma.BookingUpdateInput> {
    requireTransaction();
    for (const item of items)
      await this.db.bookingItem.update({
        where: { id: item.id, bookingId },
        data: {
          startAt: item.startAt,
          endAt: item.endAt,
          serviceDuration: item.serviceDuration,
          staffId: item.staffId,
          staffName: item.staffName,
        },
      });
    return {
      startAt: session.startAt,
      endAt: session.endAt,
      groupSession: { connect: { id: session.id } },
      groupSessionVersion: session.version,
    };
  }

  private changed(): AppException {
    return new AppException(
      ErrorCode.GROUP_SESSION_CONCURRENT_UPDATE,
      HttpStatus.CONFLICT,
    );
  }
}
