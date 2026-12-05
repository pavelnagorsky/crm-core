import { vi } from 'vitest';
import { BookingAbonementService } from '../services/booking-abonement.service.js';

/** BookingAbonementService for a client without abonements: no token, nothing to hold. */
export function bookingAbonementStub(): BookingAbonementService {
  return {
    phoneTokenMatches: vi.fn().mockResolvedValue(false),
    holdForCreate: vi.fn().mockResolvedValue(null),
    holdForEdit: vi.fn().mockResolvedValue(undefined),
  } as unknown as BookingAbonementService;
}
