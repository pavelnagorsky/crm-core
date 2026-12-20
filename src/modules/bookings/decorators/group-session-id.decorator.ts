import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

/** `groupSessionId` of a booking request (docs/group-sessions-api.md): seats in a class. */
export function GroupSessionIdField(): PropertyDecorator {
  return applyDecorators(
    ApiProperty({
      type: String,
      format: 'uuid',
      required: false,
      nullable: true,
      description:
        'The group session to book (docs/group-sessions-api.md). Its service, staff member and time are taken, partySize is the number of seats (seatsPerBooking; online at most 4, else 400 BOOKING_PARTY_NOT_ALLOWED). startAt is not needed and not read. Not with serviceId, serviceIds, bundleId, staffId, staffAssignments, durations or custom time (400 BOOKING_SELECTION_CONFLICT); items may hold one entry of the session service with its price choices. 404 GROUP_SESSION_NOT_FOUND, 409 GROUP_SESSION_CLOSED, GROUP_SESSION_FULL { seats, taken, heldForWaitlist }, BOOKING_GROUP_CLIENT_EXISTS, GROUP_SESSION_CONCURRENT_UPDATE. A group service without it: 400 GROUP_SERVICE_NEEDS_SESSION',
    }),
    IsOptional(),
    IsUUID(),
  );
}
