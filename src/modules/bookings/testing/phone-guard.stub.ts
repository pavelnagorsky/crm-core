import { BookingPhoneGuardService } from '../services/booking-phone-guard.service.js';

/** Every phone is verified, unless the test overrides admit. */
export function phoneGuardStub(
  admit = vi.fn().mockResolvedValue({ unverified: false, requestIp: null }),
): BookingPhoneGuardService {
  return { admit } as unknown as BookingPhoneGuardService;
}
