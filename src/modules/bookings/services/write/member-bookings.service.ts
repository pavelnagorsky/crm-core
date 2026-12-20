import { Injectable } from '@nestjs/common';
import { GroupSeriesMember, GroupSession } from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { BookingCommands } from '../../booking-commands.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { MemberBookingOptions } from '../../interfaces/member-booking-options.interface.js';
import { SeriesEnrollment } from '../../interfaces/series-enrollment.interface.js';
import { bulkSkipReason } from '../../rules/bulk-booking-skip.rules.js';

/**
 * Bookings of one permanent member in sessions of the series, each its own ordinary creation
 * (docs/companies-groups-tech.md, 6.3). One after another by time: every next one sees the visits
 * of the abonement the previous ones took.
 */
@Injectable()
export class MemberBookingsService {
  constructor(private readonly commands: BookingCommands) {}

  async book(
    member: GroupSeriesMember,
    sessions: readonly GroupSession[],
    options: MemberBookingOptions,
  ): Promise<SeriesEnrollment> {
    const result: SeriesEnrollment = { booked: [], skipped: [] };
    for (const session of sessions) {
      const place = { sessionId: session.id, startAt: session.startAt };
      try {
        const booking = await this.commands.createForMember(
          session.locationId,
          {
            memberId: member.id,
            clientId: member.clientId,
            partySize: member.partySize,
            sessionId: session.id,
            allowOverbook: options.allowOverbook,
            notifyClient: options.notifyClient,
          },
          options.actor,
          options.ownStaffId,
        );
        // Booked before and cancelled since by a person: it stays cancelled.
        if (booking.status === BookingStatus.CANCELLED)
          throw new AppException(ErrorCode.BOOKING_ALREADY_CANCELLED);
        result.booked.push({
          ...place,
          bookingId: booking.id,
          byAbonement: booking.items.some(
            (item) => item.abonementAccountId !== null,
          ),
        });
      } catch (error) {
        result.skipped.push({ ...place, reason: bulkSkipReason(error) });
      }
    }
    return result;
  }
}
