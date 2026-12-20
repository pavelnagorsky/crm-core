import { Injectable } from '@nestjs/common';
import {
  BookingStatus,
  GroupSessionStatus,
  GroupWaitlistEntry,
  GroupWaitlistStatus,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { GroupWaitlistFacade } from '../../../group-sessions/group-waitlist.facade.js';
import {
  isWaitlistOpen,
  waitlistClosesAt,
} from '../../../group-sessions/rules/waitlist.rules.js';
import { LocationService } from '../../../location/services/location.service.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { WaitlistGuestStatus } from '../../enums/waitlist-guest-status.enum.js';
import { WaitlistGuestView } from '../../interfaces/waitlist-guest-view.interface.js';
import { PublicGroupSessionsService } from './public-group-sessions.service.js';

const CLOSED: Record<
  Exclude<GroupWaitlistStatus, 'WAITING' | 'ENROLLED'>,
  WaitlistGuestStatus
> = {
  [GroupWaitlistStatus.LEFT]: WaitlistGuestStatus.LEFT,
  [GroupWaitlistStatus.REMOVED]: WaitlistGuestStatus.REMOVED,
  [GroupWaitlistStatus.FAILED]: WaitlistGuestStatus.REMOVED,
};

/** The waitlist link: where the guest stands, and what the seats cost (docs/group-sessions-api.md). */
@Injectable()
export class WaitlistGuestService {
  constructor(
    private readonly db: DatabaseService,
    private readonly waitlists: GroupWaitlistFacade,
    private readonly sessions: PublicGroupSessionsService,
    private readonly locations: LocationService,
    private readonly staff: StaffService,
  ) {}

  async view(
    entry: GroupWaitlistEntry,
    now = new Date(),
  ): Promise<WaitlistGuestView> {
    const session = await this.db.groupSession.findUniqueOrThrow({
      where: { id: entry.sessionId },
      include: { service: { select: { title: true } } },
    });
    const settings = await this.locations.getBookingSettings(entry.locationId);
    const [staffNames, price, booking] = await Promise.all([
      this.staff.namesByIds([session.staffId]),
      this.sessions.priceOf(session, entry.seats),
      entry.bookingId
        ? this.db.booking.findFirst({
            where: {
              id: entry.bookingId,
              deletedAt: null,
              status: { not: BookingStatus.CANCELLED },
            },
            select: { id: true },
          })
        : null,
    ]);
    const open = isWaitlistOpen(session, settings.waitlistCutoffMinutes, now);
    const status = this.status(entry, session, open, now);
    return {
      entry,
      status,
      position:
        status === WaitlistGuestStatus.WAITING
          ? await this.waitlists.position(entry)
          : null,
      startAt: session.startAt,
      endAt: session.endAt,
      timezone: settings.timezone,
      serviceTitle: session.service.title,
      staffName: staffNames.get(session.staffId) ?? '',
      price,
      waitlistUntil:
        status === WaitlistGuestStatus.WAITING && open
          ? waitlistClosesAt(session, settings.waitlistCutoffMinutes)
          : null,
      bookingId: booking?.id ?? null,
    };
  }

  private status(
    entry: GroupWaitlistEntry,
    session: { status: GroupSessionStatus; startAt: Date },
    open: boolean,
    now: Date,
  ): WaitlistGuestStatus {
    if (entry.status === GroupWaitlistStatus.ENROLLED)
      return WaitlistGuestStatus.ENROLLED;
    if (session.status === GroupSessionStatus.CANCELLED)
      return WaitlistGuestStatus.CANCELLED;
    if (entry.status !== GroupWaitlistStatus.WAITING)
      return CLOSED[entry.status];
    // Past the cutoff the line books nobody: the guest waits no more.
    return session.startAt <= now || !open
      ? WaitlistGuestStatus.PAST
      : WaitlistGuestStatus.WAITING;
  }
}
