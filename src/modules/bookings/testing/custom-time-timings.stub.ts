import { vi } from 'vitest';
import { BookingCompositionService } from '../services/booking-composition.service.js';

/**
 * A composition service whose lines all keep their stored intervals (as custom time lines) and
 * whose services are fixed length: for specs of moves that do not test the buffer cut.
 */
export function customTimeTimingsStub(): BookingCompositionService {
  return {
    timings: vi.fn(
      async (booking: { items: readonly { id: string }[] }) =>
        new Map(booking.items.map((item) => [item.id, null])),
    ),
    lineServices: vi.fn(async () => new Map()),
  } as unknown as BookingCompositionService;
}
