import { uuidV5 } from '../../utils/uuid-v5.js';

/** Namespace of the create_booking keys: a fixed random id. */
const CREATE_BOOKING_NAMESPACE = '4c0a3c63-3b8e-4f43-9d3b-8f8f0d1c7a21';

/**
 * The idempotency key of a create_booking call: the same connection, location day and fields give the same key, so
 * a program that repeats a call gets the booking it made. The next day the same fields make a new booking.
 */
export function createBookingKey(
  connectionId: string,
  day: string,
  fields: Readonly<Record<string, unknown>>,
): string {
  const sorted = Object.keys(fields)
    .sort()
    .map((key) => [key, fields[key]]);
  return uuidV5(
    CREATE_BOOKING_NAMESPACE,
    JSON.stringify([connectionId, day, sorted]),
  );
}
