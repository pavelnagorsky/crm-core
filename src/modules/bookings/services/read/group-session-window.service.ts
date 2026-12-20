import { Injectable } from '@nestjs/common';
import { GroupSession } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { GroupSeriesFacade } from '../../../group-sessions/group-series.facade.js';
import { GroupSessionsFacade } from '../../../group-sessions/group-sessions.facade.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { bookingWithItemsInclude } from '../../constants/booking-with-items.include.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { GroupSessionWindow } from '../../interfaces/group-session-window.interface.js';
import { BookingOccupancyService } from './booking-occupancy.service.js';
import { BookingPaymentReadService } from './booking-payment-read.service.js';

/** The window of a group session (docs/companies-groups-tech.md, 6.4). */
@Injectable()
export class GroupSessionWindowService {
  constructor(
    private readonly db: DatabaseService,
    private readonly sessions: GroupSessionsFacade,
    private readonly series: GroupSeriesFacade,
    private readonly occupancy: BookingOccupancyService,
    private readonly payments: BookingPaymentReadService,
    private readonly staff: StaffService,
  ) {}

  async window(session: GroupSession): Promise<GroupSessionWindow> {
    const { id, seriesId } = session;
    const [service, staffNames, series, members, seats, bookings] =
      await Promise.all([
        this.db.service.findUniqueOrThrow({
          where: { id: session.serviceId },
          select: { title: true, seatsPerBooking: true },
        }),
        this.staff.namesByIds([session.staffId]),
        seriesId ? this.series.findSeries(seriesId) : null,
        seriesId ? this.series.activeMembers(seriesId) : [],
        this.occupancy.sessionSeats([id]),
        this.db.booking.findMany({
          where: {
            groupSessionId: id,
            deletedAt: null,
            status: { not: BookingStatus.CANCELLED },
          },
          include: bookingWithItemsInclude,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
      ]);
    const payments = await this.payments.summaries(bookings);
    const permanent = new Set(members.map((member) => member.clientId));
    const seatsTaken = seats.get(id)?.seats ?? 0;
    return {
      session,
      serviceTitle: service.title,
      seatsPerBooking: service.seatsPerBooking ?? 1,
      staffName: staffNames.get(session.staffId) ?? '',
      series,
      seatsTaken,
      availability: this.sessions.availability(session, seatsTaken),
      participants: bookings.map((booking) => ({
        booking,
        payment: payments.get(booking.id)!,
        permanent: booking.clientId !== null && permanent.has(booking.clientId),
      })),
    };
  }
}
