import { createHash } from 'node:crypto';
import { ManualCreateBookingDto } from '../dto/manual-create-booking.dto.js';

/** JSON with object keys sorted, so the same body always hashes the same. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== 'object') return value ?? null;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
  );
}

/**
 * Hash of a manual booking request with an idempotency key: the whole body but the key and
 * the stock option, so a retry that may now receive missing stock is still the same request.
 */
export function manualBookingRequestHash(
  locationId: string,
  dto: ManualCreateBookingDto,
): string {
  const { idempotencyKey: _key, adjustMissingStock: _stock, ...body } = dto;
  return createHash('sha256')
    .update(JSON.stringify({ locationId, channel: 'MANUAL', body: canonical(body) }))
    .digest('hex');
}
