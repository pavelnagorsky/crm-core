import { BusinessRole } from '@prisma/client';
import { tokenPayload } from '../../../auth/testing/factories/token-payload.factory.js';
import { ClientHistoryAccessService } from './client-history-access.service.js';

describe('ClientHistoryAccessService', () => {
  const staff = { accessProfilesForUser: vi.fn() };
  const bookings = { staffIdsByBookings: vi.fn() };
  const service = new ClientHistoryAccessService(
    staff as never,
    bookings as never,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    staff.accessProfilesForUser.mockResolvedValue([
      { id: 'anna', locationId: 'location-1' },
    ]);
    bookings.staffIdsByBookings.mockResolvedValue(
      new Map([
        ['b-own', ['anna']],
        ['b-other', ['boris']],
      ]),
    );
  });

  it('reads no profile and no booking staff for a caller who reads every booking', async () => {
    const answers = await service.canOpen(tokenPayload(BusinessRole.MANAGER), [
      { locationId: 'location-1', bookingId: 'b-other' },
      { locationId: 'location-1', bookingId: null },
    ]);
    expect(answers).toEqual([true, true]);
    expect(staff.accessProfilesForUser).not.toHaveBeenCalled();
    expect(bookings.staffIdsByBookings).not.toHaveBeenCalled();
  });

  it('checks a limited caller against the staff of each booking in one batch', async () => {
    const answers = await service.canOpen(tokenPayload(BusinessRole.STAFF), [
      { locationId: 'location-1', bookingId: 'b-own' },
      { locationId: 'location-1', bookingId: 'b-other' },
      { locationId: 'location-1', bookingId: 'b-known', staffIds: ['anna'] },
      { locationId: 'location-1', bookingId: null },
    ]);
    expect(answers).toEqual([true, false, true, false]);
    expect(staff.accessProfilesForUser).toHaveBeenCalledTimes(1);
    expect(bookings.staffIdsByBookings).toHaveBeenCalledTimes(1);
    expect(bookings.staffIdsByBookings).toHaveBeenCalledWith([
      'b-own',
      'b-other',
    ]);
  });
});
