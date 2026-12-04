import { StaffNotificationFeedService } from './staff-notification-feed.service.js';

function setup() {
  const rows = {
    feed: vi.fn().mockResolvedValue([]),
    unread: vi.fn(),
    markRead: vi.fn().mockResolvedValue(true),
    markAllRead: vi.fn(),
  };
  const reader = {
    locationBrands: vi.fn(async (ids: string[]) => {
      const brands = new Map([
        ['center', 'brand'],
        ['north', 'brand'],
        ['other', 'brand-2'],
      ]);
      return new Map(
        ids.flatMap((id) => (brands.has(id) ? [[id, brands.get(id)!]] : [])),
      );
    }),
  };
  return {
    feed: new StaffNotificationFeedService(rows as never, reader as never),
    rows,
  };
}

describe('StaffNotificationFeedService: brand rows', () => {
  it('brand rows count in the bell of every location of the brand, not in the dots', async () => {
    const { feed, rows } = setup();
    rows.unread.mockResolvedValue({
      byLocation: new Map([['center', 2]]),
      byBrand: new Map([['brand', 1]]),
    });
    expect(await feed.unread('irina', ['center', 'north', 'other'])).toEqual([
      { locationId: 'center', count: 2, total: 3 },
      { locationId: 'north', count: 0, total: 1 },
    ]);
    expect(rows.unread).toHaveBeenCalledWith(
      'irina',
      ['center', 'north', 'other'],
      ['brand', 'brand-2'],
    );
  });

  it('the feed, read and read-all of a location take the rows of its brand', async () => {
    const { feed, rows } = setup();
    await feed.page('irina', 'north', undefined, 30);
    expect(rows.feed).toHaveBeenCalledWith('irina', 'north', 'brand', null, 31);
    await feed.markRead('irina', 'north', 'n1');
    expect(rows.markRead).toHaveBeenCalledWith(
      'irina',
      'north',
      'brand',
      'n1',
      expect.any(Date),
    );
    const before = new Date('2026-12-04T10:00:00Z');
    await feed.markAllRead('irina', 'north', before);
    expect(rows.markAllRead).toHaveBeenCalledWith(
      'irina',
      'north',
      'brand',
      before,
      expect.any(Date),
    );
  });

  it('an unknown location has an empty feed', async () => {
    const { feed, rows } = setup();
    expect(await feed.page('irina', 'gone', undefined, 30)).toEqual({
      items: [],
      nextCursor: null,
    });
    expect(rows.feed).not.toHaveBeenCalled();
  });
});
