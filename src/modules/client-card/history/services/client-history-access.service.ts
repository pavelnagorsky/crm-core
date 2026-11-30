import { Injectable } from '@nestjs/common';
import { ClientBookingHistoryService } from '../../../bookings/services/read/client-booking-history.service.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { ClientHistoryOpenTarget } from '../interfaces/client-history-open-target.interface.js';
import {
  canOpenBooking,
  canOpenOrder,
  readsOwnBookings,
} from '../rules/client-history-open.rules.js';

/** Whether the caller may open what a row of the client history points to. */
@Injectable()
export class ClientHistoryAccessService {
  constructor(
    private readonly staff: StaffService,
    private readonly bookings: ClientBookingHistoryService,
  ) {}

  /**
   * One answer per target, in order. The staff of bookings and the caller's staff profiles are
   * read at most once for the whole batch, and only when a booking is limited to its staff.
   */
  async canOpen(
    token: TokenPayloadDto,
    targets: readonly ClientHistoryOpenTarget[],
  ): Promise<boolean[]> {
    const limited = targets.filter(
      (target) =>
        target.bookingId !== null && readsOwnBookings(token, target.locationId),
    );
    const unknownStaff = limited.flatMap((target) =>
      target.staffIds || target.bookingId === null ? [] : [target.bookingId],
    );
    const [staffByBooking, profiles] = await Promise.all([
      unknownStaff.length > 0
        ? this.bookings.staffIdsByBookings(unknownStaff)
        : Promise.resolve(new Map<string, string[]>()),
      limited.length > 0
        ? this.staff.accessProfilesForUser(token.sub)
        : Promise.resolve([]),
    ]);
    const ownStaffByLocation = new Map(
      profiles.map((profile) => [profile.locationId, profile.id]),
    );
    return targets.map((target) =>
      target.bookingId === null
        ? canOpenOrder(token, target.locationId)
        : canOpenBooking(
            token,
            target.locationId,
            target.staffIds ?? staffByBooking.get(target.bookingId) ?? [],
            ownStaffByLocation.get(target.locationId),
          ),
    );
  }
}
