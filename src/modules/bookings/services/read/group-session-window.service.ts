import { Injectable } from '@nestjs/common';
import { GroupSession } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { GroupSeriesFacade } from '../../../group-sessions/group-series.facade.js';
import { GroupWaitlistFacade } from '../../../group-sessions/group-waitlist.facade.js';
import {
  isWaitlistOpen,
  waitlistClosesAt,
} from '../../../group-sessions/rules/waitlist.rules.js';
import { LocationService } from '../../../location/services/location.service.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { bookingWithItemsInclude } from '../../constants/booking-with-items.include.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { GroupSessionWindow } from '../../interfaces/group-session-window.interface.js';
import { SessionSeatsReader } from './session-seats.service.js';
import { BookingPaymentReadService } from './booking-payment-read.service.js';

/** The window of a group session (docs/companies-groups-tech.md, 6.4). */
@Injectable()
export class GroupSessionWindowService {
  constructor(
    private readonly db: DatabaseService,
    private readonly waitlists: GroupWaitlistFacade,
    private readonly locations: LocationService,
    private readonly series: GroupSeriesFacade,
    private readonly seatsReader: SessionSeatsReader,
    private readonly payments: BookingPaymentReadService,
    private readonly staff: StaffService,
  ) {}

  async window(session: GroupSession): Promise<GroupSessionWindow> {
    const { id, seriesId } = session;
    const [service, staffNames, series, members, seats, bookings, waitlist] =
      await Promise.all([
        this.db.service.findUniqueOrThrow({
          where: { id: session.serviceId },
          select: { title: true, seatsPerBooking: true },
        }),
        this.staff.namesByIds([session.staffId]),
        seriesId ? this.series.findSeries(seriesId) : null,
        seriesId ? this.series.activeMembers(seriesId) : [],
        this.seatsReader.read([session]),
        this.db.booking.findMany({
          where: {
            groupSessionId: id,
            deletedAt: null,
            status: { not: BookingStatus.CANCELLED },
          },
          include: bookingWithItemsInclude,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        this.waitlists.line(id),
      ]);
    const { waitlistCutoffMinutes } = await this.locations.getBookingSettings(
      session.locationId,
    );
    const payments = await this.payments.summaries(bookings);
    const permanent = new Set(members.map((member) => member.clientId));
    const {
      taken: seatsTaken,
      free,
      heldForWaitlist,
      seatsLeft,
    } = seats.get(id)!;
    const availability = { free, heldForWaitlist, seatsLeft };
    const now = new Date();
    return {
      session,
      serviceTitle: service.title,
      seatsPerBooking: service.seatsPerBooking ?? 1,
      staffName: staffNames.get(session.staffId) ?? '',
      series,
      seatsTaken,
      availability,
      // Past the cutoff nobody waits: the line is shown only while it may still get seats.
      waitlist: session.startAt > now ? waitlist : [],
      waitlistClosesAt: isWaitlistOpen(session, waitlistCutoffMinutes, now)
        ? waitlistClosesAt(session, waitlistCutoffMinutes)
        : null,
      participants: bookings.map((booking) => ({
        booking,
        payment: payments.get(booking.id)!,
        permanent: booking.clientId !== null && permanent.has(booking.clientId),
      })),
    };
  }
}
