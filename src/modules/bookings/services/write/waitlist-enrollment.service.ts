import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  GroupSessionStatus,
  GroupWaitlistEntry,
  GroupWaitlistStatus,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { SYSTEM_ACTOR } from '../../../domain-events/constants/system-actor.js';
import { GroupWaitlistFacade } from '../../../group-sessions/group-waitlist.facade.js';
import { isWaitlistOpen } from '../../../group-sessions/rules/waitlist.rules.js';
import { LocationService } from '../../../location/services/location.service.js';
import { BookingCommands } from '../../booking-commands.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { WaitlistStaffEnrollment } from '../../interfaces/waitlist-staff-enrollment.interface.js';
import { SessionSeatsReader } from '../read/session-seats.service.js';
import { GroupSeatsService } from './group-seats.service.js';

/** The line moved under us: look at it again. */
const RETRY_CODES: readonly string[] = [
  ErrorCode.WAITLIST_ENTRY_CLOSED.code,
  ErrorCode.GROUP_SESSION_CONCURRENT_UPDATE.code,
  ErrorCode.GROUP_SESSION_FULL.code,
  ErrorCode.GROUP_SESSION_CLOSED.code,
  ErrorCode.WAITLIST_CLOSED.code,
];
const MAX_RETRIES = 3;

/**
 * Seats freed up: the first guests of the line are booked, strictly in turn (docs/
 * companies-groups-tech.md, 8.2). The first one blocks the rest: two people do not get one seat,
 * and nobody behind them goes first. Safe to run again: a booked guest leaves the line in the
 * transaction of the booking.
 */
@Injectable()
export class WaitlistEnrollmentService {
  private readonly logger = new Logger(WaitlistEnrollmentService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly commands: BookingCommands,
    private readonly seats: GroupSeatsService,
    private readonly seatsReader: SessionSeatsReader,
    private readonly waitlists: GroupWaitlistFacade,
    private readonly locations: LocationService,
  ) {}

  /** Books the line while the seats last; the number of guests booked. */
  async enroll(sessionId: string): Promise<number> {
    let booked = 0;
    let retries = 0;
    for (;;) {
      const next = await this.nextInLine(sessionId);
      if (!next) return booked;
      try {
        await this.commands.createFromWaitlist({ entry: next, inTurn: true });
        booked++;
        retries = 0;
      } catch (error) {
        if (!(error instanceof AppException)) throw error;
        if (RETRY_CODES.includes(error.errorCode)) {
          if (++retries > MAX_RETRIES) {
            this.logger.warn(
              `waitlist enrollment gave up for now: sessionId=${sessionId} entryId=${next.id} code=${error.errorCode}`,
            );
            return booked;
          }
          continue;
        }
        if (error.getStatus() >= 500) throw error;
        // The guest cannot be booked (banned, service off sale, phone limit): the next one may be.
        await this.waitlists.close(
          next,
          { status: GroupWaitlistStatus.FAILED, failReason: error.errorCode },
          SYSTEM_ACTOR,
        );
        this.logger.warn(
          `waitlist entry failed: entryId=${next.id} sessionId=${sessionId} reason=${error.errorCode}`,
        );
      }
    }
  }

  /**
   * Staff book a guest of the line out of turn, from the window of the session, before it starts.
   * More people than seats needs allowOverbook (409 GROUP_SESSION_FULL).
   */
  async enrollByStaff(
    sessionId: string,
    entryId: string,
    staff: WaitlistStaffEnrollment,
  ): Promise<BookingWithItems> {
    const entry = await this.waitlists.inSession(sessionId, entryId);
    return this.commands.createFromWaitlist({ entry, inTurn: false }, staff);
  }

  /** Staff take a guest off the line; 409 WAITLIST_ENTRY_CLOSED when they were booked meanwhile. */
  async remove(
    sessionId: string,
    entryId: string,
    actor: AuditActor,
  ): Promise<void> {
    const entry = await this.waitlists.inSession(sessionId, entryId);
    await this.waitlists.close(
      entry,
      { status: GroupWaitlistStatus.REMOVED },
      actor,
    );
  }

  /** The first guest of the line when their seats are free now and the line still books. */
  private nextInLine(sessionId: string): Promise<GroupWaitlistEntry | null> {
    return this.db.$transaction(async (tx) => {
      const session = await this.seats.lock(tx, sessionId).catch((error) => {
        if (
          error instanceof AppException &&
          error.getStatus() === HttpStatus.CONFLICT
        )
          return null;
        throw error;
      });
      if (session?.status !== GroupSessionStatus.SCHEDULED) return null;
      const { waitlistCutoffMinutes } = await this.locations.bookingWindowIn(
        tx,
        session.locationId,
      );
      if (!isWaitlistOpen(session, waitlistCutoffMinutes, new Date()))
        return null;
      const first = await this.waitlists.first(tx, sessionId);
      if (!first) return null;
      const { free } = (await this.seatsReader.read([session], tx)).get(
        sessionId,
      )!;
      return first.seats <= free ? first : null;
    });
  }
}
