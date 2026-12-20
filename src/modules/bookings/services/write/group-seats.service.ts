import { HttpStatus, Injectable } from '@nestjs/common';
import { GroupSession, GroupSessionStatus, Prisma } from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { GroupSessionsFacade } from '../../../group-sessions/group-sessions.facade.js';
import { LocationService } from '../../../location/services/location.service.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { SeatsClaim } from '../../interfaces/seats-claim.interface.js';
import {
  isSameVisit,
  isSessionOpenOnline,
  sessionMinutes,
} from '../../rules/group-participant.rules.js';
import { BookingOccupancyService } from '../read/booking-occupancy.service.js';

type Tx = Prisma.TransactionClient;

/**
 * Seats of group sessions in booking writes (docs/companies-groups-tech.md, 6.2): a session is
 * locked after the abonements and before the booking row, its seats are counted under the lock.
 */
@Injectable()
export class GroupSeatsService {
  constructor(
    private readonly sessions: GroupSessionsFacade,
    private readonly occupancy: BookingOccupancyService,
    private readonly locations: LocationService,
    private readonly staff: StaffService,
  ) {}

  /** Locks a session as it is now. */
  async lock(tx: Tx, sessionId: string): Promise<GroupSession> {
    const [session] = await this.sessions.lockForSeats(tx, [sessionId]);
    if (!session) throw this.changed();
    return session;
  }

  /**
   * Locks the session a booking was prepared for, with `alsoLocked` in one pass: 409
   * GROUP_SESSION_CONCURRENT_UPDATE when its service, time or staff member is not the prepared one.
   */
  async lockPrepared(
    tx: Tx,
    prepared: GroupSession,
    alsoLocked: readonly string[] = [],
  ): Promise<GroupSession> {
    const locked = await this.sessions.lockForSeats(tx, [
      ...new Set([prepared.id, ...alsoLocked]),
    ]);
    const session = locked.find((item) => item.id === prepared.id);
    if (!session || !isSameVisit(session, prepared)) throw this.changed();
    return session;
  }

  /** 409 GROUP_SESSION_CLOSED: cancelled, or for a guest not open online any more. */
  async assertOpen(session: GroupSession, online: boolean): Promise<void> {
    const open = online
      ? isSessionOpenOnline(
          session,
          await this.locations.getBookingSettings(session.locationId),
          new Date(),
        )
      : session.status === GroupSessionStatus.SCHEDULED;
    if (!open)
      throw new AppException(
        ErrorCode.GROUP_SESSION_CLOSED,
        HttpStatus.CONFLICT,
      );
  }

  /** 409 GROUP_SESSION_FULL { seats, taken } when the locked session has no room for the claim. */
  async assertRoom(
    tx: Tx,
    session: GroupSession,
    claim: SeatsClaim,
  ): Promise<void> {
    if (claim.allowOverbook || claim.seats <= claim.held) return;
    const bookings = await this.occupancy.sessionSeats([session.id], tx);
    const taken = bookings.get(session.id)?.seats ?? 0;
    const { seatsLeft } = this.sessions.availability(session, taken);
    if (claim.seats - claim.held > seatsLeft)
      throw new AppException(
        ErrorCode.GROUP_SESSION_FULL,
        HttpStatus.CONFLICT,
        { seats: session.seats, taken },
      );
  }

  hasClient(tx: Tx, sessionId: string, clientId: string): Promise<boolean> {
    return this.occupancy.hasSessionClient(tx, sessionId, clientId);
  }

  /** One client - one active booking in a session: 409 BOOKING_GROUP_CLIENT_EXISTS. */
  async assertClientFree(
    tx: Tx,
    sessionId: string,
    clientId: string | null,
    exceptBookingId?: string,
  ): Promise<void> {
    if (
      clientId !== null &&
      (await this.occupancy.hasSessionClient(
        tx,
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
    tx: Tx,
    booking: BookingWithItems & { groupSessionId: string },
    allowOverbook: boolean,
  ): Promise<GroupSession> {
    const session = await this.lock(tx, booking.groupSessionId);
    await this.assertOpen(session, false);
    await this.assertClientFree(tx, session.id, booking.clientId, booking.id);
    await this.assertRoom(tx, session, {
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
    tx: Tx,
    bookingId: string,
    items: BookingWithItems['items'],
    session: GroupSession,
  ): Promise<Prisma.BookingUpdateInput> {
    for (const item of items)
      await tx.bookingItem.update({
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
