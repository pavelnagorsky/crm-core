import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BotGuest } from '../interfaces/bot-guest.interface.js';
import { place } from '../testing/fixtures.js';
import { LastVisits } from './last-visits.service.js';

const guest = {
  phone: '375291234567',
  client: { id: 'anna' },
  visits: { brandId: 'brand', clientId: 'anna', bookingIds: ['by-link'] },
} as unknown as BotGuest;
const item = (serviceId: string, staffId = 'olga', serviceDuration = 60) => ({
  serviceId,
  staffId,
  serviceDuration,
});

describe('LastVisits', () => {
  const visits = { lastCompleted: vi.fn() };
  const catalog = { loadForBooking: vi.fn() };
  const performers = { find: vi.fn() };
  const last = new LastVisits(
    visits as never,
    catalog as never,
    performers as never,
  );
  const request = (who = guest) => last.requestOf(who, place(), 'INSTAGRAM');

  beforeEach(() => {
    vi.resetAllMocks();
    performers.find.mockResolvedValue({ id: 'olga' });
    catalog.loadForBooking.mockResolvedValue({
      services: [
        { id: 'manicure', durationMode: 'FIXED' },
        { id: 'hall', durationMode: 'RANGE' },
      ],
      bundles: [{ id: 'set' }],
    });
  });

  it('repeats the services and the master', async () => {
    visits.lastCompleted.mockResolvedValue({
      bundleId: null,
      items: [item('manicure'), item('manicure')],
    });
    expect(await request()).toMatchObject({
      serviceIds: ['manicure'],
      durations: [],
      staffId: 'olga',
      startAt: null,
      source: 'INSTAGRAM',
    });
    expect(visits.lastCompleted).toHaveBeenCalledWith(
      { brandId: 'brand', clientId: 'anna' },
      'loc',
    );
  });

  it('keeps the length of an hourly service and takes a bundle as a whole', async () => {
    visits.lastCompleted.mockResolvedValue({
      bundleId: null,
      items: [item('hall', 'olga', 90)],
    });
    expect((await request())?.durations).toEqual([
      { serviceId: 'hall', minutes: 90 },
    ]);
    visits.lastCompleted.mockResolvedValue({
      bundleId: 'set',
      items: [item('manicure'), item('gone')],
    });
    expect(await request()).toMatchObject({ bundleId: 'set', serviceIds: [] });
  });

  it('lets anyone do it when there were several or the master is gone', async () => {
    visits.lastCompleted.mockResolvedValue({
      bundleId: null,
      items: [item('manicure'), item('hall', 'anna')],
    });
    expect((await request())?.staffId).toBeNull();
    performers.find.mockResolvedValue(null);
    visits.lastCompleted.mockResolvedValue({
      bundleId: null,
      items: [item('manicure')],
    });
    expect((await request())?.staffId).toBeNull();
  });

  it('offers nothing without a visit, a card or a service', async () => {
    visits.lastCompleted.mockResolvedValue(null);
    expect(await request()).toBeNull();
    visits.lastCompleted.mockResolvedValue({
      bundleId: null,
      items: [item('manicure'), item('gone')],
    });
    expect(await request()).toBeNull();
    expect(await request({ ...guest, phone: null })).toBeNull();
  });
});
