import { BusinessRole } from '@prisma/client';
import { tokenPayload } from '../../../auth/testing/factories/token-payload.factory.js';
import {
  canOpenBooking,
  canOpenOrder,
  readsOwnBookings,
} from './client-history-open.rules.js';

const location = 'location-1';

describe('canOpenBooking', () => {
  it('opens any booking with booking:read', () => {
    const manager = tokenPayload(BusinessRole.MANAGER);
    expect(canOpenBooking(manager, location, ['someone'], undefined)).toBe(
      true,
    );
  });

  it('opens only own bookings with booking.own:read', () => {
    const staff = tokenPayload(BusinessRole.STAFF);
    expect(readsOwnBookings(staff, location)).toBe(true);
    expect(canOpenBooking(staff, location, ['anna', 'boris'], 'anna')).toBe(
      true,
    );
    expect(canOpenBooking(staff, location, ['boris'], 'anna')).toBe(false);
  });

  it('does not open without a staff profile or in another location', () => {
    const staff = tokenPayload(BusinessRole.STAFF);
    expect(canOpenBooking(staff, location, ['anna'], undefined)).toBe(false);
    expect(canOpenBooking(staff, 'location-2', ['anna'], 'anna')).toBe(false);
  });
});

describe('canOpenOrder', () => {
  it('needs order:read of the location', () => {
    expect(canOpenOrder(tokenPayload(BusinessRole.MANAGER), location)).toBe(
      true,
    );
    expect(canOpenOrder(tokenPayload(BusinessRole.STAFF), location)).toBe(
      false,
    );
    expect(canOpenOrder(tokenPayload(BusinessRole.MANAGER), 'location-2')).toBe(
      false,
    );
  });
});
