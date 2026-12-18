import { StaffKind } from '@prisma/client';
import { ErrorCodeEntry } from '../../../shared/interfaces/error-code-entry.interface.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ServiceGuests } from '../interfaces/service-guests.interface.js';

const MIN_PEOPLE_MAX = 2;
const MAX_PEOPLE_MAX = 50;

/**
 * The code of the first broken guest rule of a service, or null when it is valid
 * (docs/resources-rental-tech.md, sections 2, 6 and 8.3). Guests exist only on a resource.
 * peopleIncluded lies in 1..peopleMax and defaults to all; the extra price is needed when
 * some guests are not included. One counter per service: maxPartySize > 1 and peopleMax > 1 never meet.
 */
export function serviceGuestsError(
  guests: ServiceGuests,
): ErrorCodeEntry | null {
  const { peopleMax, peopleIncluded, extraPersonPrice } = guests;
  if (peopleMax === null) {
    return peopleIncluded === null && extraPersonPrice === null
      ? null
      : ErrorCode.SERVICE_PEOPLE_INVALID;
  }
  if (guests.performerKind !== StaffKind.RESOURCE)
    return ErrorCode.SERVICE_PEOPLE_INVALID;
  if (peopleMax < MIN_PEOPLE_MAX || peopleMax > MAX_PEOPLE_MAX)
    return ErrorCode.SERVICE_PEOPLE_INVALID;
  if (
    peopleIncluded !== null &&
    (peopleIncluded < 1 || peopleIncluded > peopleMax)
  )
    return ErrorCode.SERVICE_PEOPLE_INVALID;
  if (extraPersonPrice !== null && extraPersonPrice < 0)
    return ErrorCode.SERVICE_PEOPLE_INVALID;
  if ((peopleIncluded ?? peopleMax) < peopleMax && extraPersonPrice === null)
    return ErrorCode.SERVICE_PEOPLE_INVALID;
  if ((guests.maxPartySize ?? 1) > 1) return ErrorCode.SERVICE_PARTY_MODE_CONFLICT;
  return null;
}

/** The guest fields of a service for the audit line of its creation; nothing without guests. */
export function serviceGuestsPayload(service: {
  peopleMax: number | null;
  peopleIncluded: number | null;
  extraPersonPrice: { toString(): string } | null;
}):
  | { peopleMax: number; peopleIncluded: number; extraPersonPrice?: string }
  | undefined {
  if (service.peopleMax === null) return undefined;
  return {
    peopleMax: service.peopleMax,
    peopleIncluded: service.peopleIncluded ?? service.peopleMax,
    ...(service.extraPersonPrice && {
      extraPersonPrice: service.extraPersonPrice.toString(),
    }),
  };
}
