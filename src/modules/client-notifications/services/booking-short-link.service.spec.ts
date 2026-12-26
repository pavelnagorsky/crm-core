import { ConfigService } from '@nestjs/config';
import { DatabaseService } from '../../../database/database.service.js';
import { shortLinkCode, shortLinkHost } from '../rules/sms-link.rules.js';
import { BookingShortLinkService } from './booking-short-link.service.js';

function setup(found: ({ code: string } | null)[]) {
  const findUnique = vi.fn();
  for (const row of found) findUnique.mockResolvedValueOnce(row);
  const db = {
    bookingShortLink: {
      findUnique,
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  };
  const config = {
    get: vi.fn().mockReturnValue({ domain: 'https://klendo.by' }),
  };
  const service = new BookingShortLinkService(
    db as unknown as DatabaseService,
    config as unknown as ConfigService,
  );
  return { service, db };
}

describe('BookingShortLinkService', () => {
  it('keeps the existing code of a booking', async () => {
    const { service, db } = setup([{ code: 'Ab3dE7k' }]);
    await expect(service.url('b1')).resolves.toBe('klendo.by/v/Ab3dE7k');
    expect(db.bookingShortLink.createMany).not.toHaveBeenCalled();
  });

  it('absoluteUrl: the same link with the scheme of the domain', async () => {
    const { service } = setup([{ code: 'Ab3dE7k' }]);
    await expect(service.absoluteUrl('b1')).resolves.toBe(
      'https://klendo.by/v/Ab3dE7k',
    );
  });

  it('creates a code, retrying a taken one', async () => {
    // Not found, insert skipped (code taken), not found, insert, found.
    const { service, db } = setup([null, null, { code: 'Zz9yX8w' }]);
    await expect(service.getOrCreate('b1')).resolves.toBe('Zz9yX8w');
    expect(db.bookingShortLink.createMany).toHaveBeenCalledTimes(2);
    expect(db.bookingShortLink.createMany.mock.calls[0][0]).toMatchObject({
      skipDuplicates: true,
      data: [{ bookingId: 'b1' }],
    });
  });

  it('gives up after a few taken codes', async () => {
    const { service } = setup(Array.from({ length: 6 }, () => null));
    await expect(service.getOrCreate('b1')).rejects.toThrow();
  });

  it('resolve: the booking id, null for an unknown code or a deleted booking', async () => {
    const { service, db } = setup([]);
    db.bookingShortLink.findUnique
      .mockResolvedValueOnce({ bookingId: 'b1', booking: { deletedAt: null } })
      .mockResolvedValueOnce({
        bookingId: 'b2',
        booking: { deletedAt: new Date() },
      })
      .mockResolvedValueOnce(null);
    await expect(service.resolve('Ab3dE7k')).resolves.toBe('b1');
    await expect(service.resolve('Ab3dE7k')).resolves.toBeNull();
    await expect(service.resolve('Ab3dE7k')).resolves.toBeNull();
    await expect(service.resolve('a/b')).resolves.toBeNull();
    expect(db.bookingShortLink.findUnique).toHaveBeenCalledTimes(3);
  });

  it('sample has the length of a real link', () => {
    expect(setup([]).service.sample()).toBe('klendo.by/v/Ab3dE7k');
  });
});

it('shortLinkCode: 7 characters of [0-9A-Za-z]', () => {
  for (let i = 0; i < 50; i++)
    expect(shortLinkCode()).toMatch(/^[0-9A-Za-z]{7}$/);
});

it('shortLinkHost drops the scheme and keeps the port', () => {
  expect(shortLinkHost('https://stage.klendo.by')).toBe('stage.klendo.by');
  expect(shortLinkHost('http://localhost:8083')).toBe('localhost:8083');
});
