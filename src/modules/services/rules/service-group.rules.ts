import { DurationMode, ServiceKind, StaffKind } from '@prisma/client';
import { ServiceGroup } from '../interfaces/service-group.interface.js';

const MAX_GROUP_SEATS = 200;
const MAX_SEATS_PER_BOOKING = 20;

/**
 * Whether the kind of a service fits its other settings (docs/companies-groups-tech.md, 2.2): a
 * group service is led by people, has one length and its own seats, and takes no company; an
 * individual one has no seats. The same rule is a CHECK in the database.
 */
export function isServiceGroupValid(service: ServiceGroup): boolean {
  const { groupSeats, seatsPerBooking } = service;
  if (service.kind === ServiceKind.INDIVIDUAL)
    return groupSeats === null && seatsPerBooking === null;
  return (
    service.performerKind === StaffKind.PERSON &&
    service.durationMode === DurationMode.FIXED &&
    service.maxPartySize === null &&
    groupSeats !== null &&
    groupSeats >= 1 &&
    groupSeats <= MAX_GROUP_SEATS &&
    seatsPerBooking !== null &&
    seatsPerBooking >= 1 &&
    seatsPerBooking <= Math.min(MAX_SEATS_PER_BOOKING, groupSeats)
  );
}
