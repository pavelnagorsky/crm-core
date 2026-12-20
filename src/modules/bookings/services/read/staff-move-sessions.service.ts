import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { GroupSessionsFacade } from '../../../group-sessions/group-sessions.facade.js';
import { LocationService } from '../../../location/services/location.service.js';
import { ClientBookingSlotsRequestDto } from '../../dto/client-booking-slots-request.dto.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { StaffMoveSession } from '../../interfaces/staff-move-session.interface.js';
import { SessionSeatsReader } from './session-seats.service.js';

/**
 * Sessions staff can move a participant to (POST bookings/:id/move-to-session): scheduled ones of
 * the same service, full ones too, since staff may book over the limit. Its own session is left out.
 */
@Injectable()
export class StaffMoveSessionsService {
  constructor(
    private readonly sessions: GroupSessionsFacade,
    private readonly seats: SessionSeatsReader,
    private readonly locations: LocationService,
  ) {}

  async list(
    booking: BookingWithItems,
    { from, to }: ClientBookingSlotsRequestDto,
    /** booking.own: only the sessions this staff member leads. */
    staffId?: string,
  ): Promise<StaffMoveSession[]> {
    const { locationId, groupSessionId } = booking;
    if (groupSessionId === null)
      throw new AppException(
        ErrorCode.BOOKING_NOT_IN_GROUP_SESSION,
        HttpStatus.CONFLICT,
      );
    const { timezone } = await this.locations.getBookingSettings(locationId);
    const listed = await this.sessions.listForStaff({
      locationId,
      startAt: TimeUtils.zonedDateStart(from, timezone),
      endAt: TimeUtils.zonedDateStart(TimeUtils.addDaysStr(to, 1), timezone),
      serviceId: booking.items[0].serviceId,
      staffId,
    });
    const others = listed.filter(({ id }) => id !== groupSessionId);
    const seats = await this.seats.read(others);
    return others.map((session) => ({
      id: session.id,
      staffId: session.staffId,
      staffName: session.staffName,
      startAt: session.startAt,
      endAt: session.endAt,
      seats: session.seats,
      seatsTaken: seats.get(session.id)!.taken,
    }));
  }
}
