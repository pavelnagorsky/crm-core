import { createHash } from 'node:crypto';
import { BookingCreationRequest } from '../interfaces/booking-creation-request.interface.js';

/**
 * The request key of a permanent member in a session: the same from the cabinet and from the
 * generator, so each member is booked for each session once, whoever comes first or comes again.
 */
export function memberBookingRequest(
  memberId: string,
  sessionId: string,
): BookingCreationRequest {
  const hash = createHash('sha256')
    .update(`group-series-member:${memberId}:${sessionId}`)
    .digest('hex');
  return {
    idempotencyKey: [
      hash.slice(0, 8),
      hash.slice(8, 12),
      hash.slice(12, 16),
      hash.slice(16, 20),
      hash.slice(20, 32),
    ].join('-'),
    creationRequestHash: hash,
  };
}
