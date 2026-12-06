import { bookingAbonementStub } from '../booking-abonement.stub.js';
import { vi } from 'vitest';
import { BookingRepricingService } from '../../services/write/booking-repricing.service.js';
import { BookingRepricing } from '../../interfaces/booking-repricing.interface.js';

/**
 * BookingRepricingService whose plan prices nothing (resolves `plan`, null by default) while
 * bookingWrite and holdLimits run for real (the limits against `plan.pricing`).
 */
export function bookingRepricingStub(
  plan: BookingRepricing | null = null,
): BookingRepricingService {
  const service = new BookingRepricingService(
    {} as never,
    {} as never,
    {} as never,
    bookingAbonementStub(),
  );
  vi.spyOn(service, 'plan').mockResolvedValue(plan);
  return service;
}
