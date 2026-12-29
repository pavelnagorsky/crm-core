import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { PrismaErrorCode } from '../../../shared/database/errors/prisma-error-codes.js';
import { TrafficSource } from '../../booking-traffic/enums/traffic-source.enum.js';
import { BookingChannelEvent } from '../enums/booking-channel-event.enum.js';
import { BookingPageScope } from '../enums/booking-page-scope.enum.js';
import { BookingChannelStatsService } from './booking-channel-stats.service.js';

const label = (id: string) => ({ id, location: { id } });

function fixture(network = false) {
  const db = {
    bookingPageStats: { findMany: vi.fn().mockResolvedValue([]), upsert: vi.fn() },
    bookingWidgetStats: { findMany: vi.fn().mockResolvedValue([]), upsert: vi.fn() },
  };
  const members = network ? [label('a'), label('b')] : [];
  const pages = {
    getPublished: vi.fn().mockResolvedValue({
      id: 'id',
      locationId: 'a',
      scope: network ? BookingPageScope.NETWORK : BookingPageScope.LOCATION,
      location: { id: 'a' },
      locations: members,
    }),
  };
  const widgets = {
    getPublished: vi.fn().mockResolvedValue({
      id: 'id',
      locationId: 'a',
      location: { id: 'a' },
      locations: members,
    }),
  };
  const bookings = { countCreatedByChannelLocations: vi.fn().mockResolvedValue([]) };
  const traffic = {
    classify: vi.fn().mockReturnValue({ source: TrafficSource.INSTAGRAM, detail: null, touch: null }),
    recordChannelEvent: vi.fn(),
  };
  return {
    db,
    bookings,
    traffic,
    pages,
    widgets,
    service: new BookingChannelStatsService(
      testDb(db),
      bookings as never,
      pages as never,
      widgets as never,
      traffic as never,
    ),
  };
}

describe.each(['page', 'widget'] as const)('BookingChannelStatsService %s', (kind) => {
  const record = (
    service: BookingChannelStatsService,
    event: BookingChannelEvent,
    locationId?: string,
    touch?: { utmSource: string },
  ) =>
    kind === 'page'
      ? service.recordPage('id', event, locationId, touch)
      : service.recordWidget('id', event, locationId, touch);
  const stats = (db: ReturnType<typeof fixture>['db']) =>
    kind === 'page' ? db.bookingPageStats : db.bookingWidgetStats;
  const key = kind === 'page' ? 'pageId' : 'widgetId';

  it('increments each event atomically without updating channel content', async () => {
    const { service, db } = fixture();
    for (const [event, field] of [
      [BookingChannelEvent.VIEW, 'views'],
      [BookingChannelEvent.FORM_OPEN, 'formOpens'],
    ] as const) {
      await record(service, event);
      expect(stats(db).upsert).toHaveBeenLastCalledWith({
        where: { [key]: 'id' },
        create: { [key]: 'id', [field]: 1 },
        update: { [field]: { increment: 1 } },
      });
    }
  });

  it('counts a funnel step in the traffic stats only, at the anchor of one location', async () => {
    const { service, db, traffic } = fixture();
    await record(service, BookingChannelEvent.SLOT_SELECT);
    expect(stats(db).upsert).not.toHaveBeenCalled();
    expect(traffic.recordChannelEvent).toHaveBeenCalledWith(
      expect.objectContaining({ locationId: 'a', event: BookingChannelEvent.SLOT_SELECT }),
    );
  });

  it('counts the event under the classified source of the visit', async () => {
    const { service, traffic } = fixture();
    const touch = { utmSource: 'ig' };
    await record(service, BookingChannelEvent.FORM_OPEN, undefined, touch);
    expect(traffic.classify).toHaveBeenCalledExactlyOnceWith(touch);
    expect(traffic.recordChannelEvent).toHaveBeenCalledExactlyOnceWith({
      locationId: 'a',
      channel: kind === 'page' ? 'PUBLIC_PAGE' : 'WIDGET',
      channelId: 'id',
      event: BookingChannelEvent.FORM_OPEN,
      source: TrafficSource.INSTAGRAM,
    });
  });

  it('counts the root view of a network channel in its totals only', async () => {
    const { service, db, traffic } = fixture(true);
    await record(service, BookingChannelEvent.VIEW);
    expect(stats(db).upsert).toHaveBeenCalledOnce();
    expect(traffic.recordChannelEvent).not.toHaveBeenCalled();
  });

  it('counts a location pick in the totals and as a view of the picked location', async () => {
    const { service, db, traffic } = fixture(true);
    await record(service, BookingChannelEvent.BRANCH_SELECT, 'b');
    expect(stats(db).upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { branchSelects: { increment: 1 } } }),
    );
    expect(traffic.recordChannelEvent).toHaveBeenCalledWith(
      expect.objectContaining({ locationId: 'b', event: BookingChannelEvent.VIEW }),
    );
  });

  it('rejects a location outside the channel before writing', async () => {
    const { service, db, traffic } = fixture(true);
    await expect(record(service, BookingChannelEvent.FORM_OPEN, 'c')).rejects.toMatchObject({
      status: 404,
      errorCode: kind === 'page' ? 'BOOKING_PAGE_NOT_FOUND' : 'BOOKING_WIDGET_NOT_FOUND',
    });
    expect(stats(db).upsert).not.toHaveBeenCalled();
    expect(traffic.recordChannelEvent).not.toHaveBeenCalled();
  });

  it('rejects unavailable channels before writing', async () => {
    const { service, db, traffic, pages, widgets } = fixture();
    const error = Object.assign(new Error('not found'), { status: 404 });
    pages.getPublished.mockRejectedValue(error);
    widgets.getPublished.mockRejectedValue(error);
    await expect(record(service, BookingChannelEvent.VIEW)).rejects.toMatchObject({ status: 404 });
    expect(stats(db).upsert).not.toHaveBeenCalled();
    expect(traffic.recordChannelEvent).not.toHaveBeenCalled();
  });

  it('handles deletion between validation and increment', async () => {
    const { service, db } = fixture();
    stats(db).upsert.mockRejectedValue({ code: PrismaErrorCode.FOREIGN_KEY_VIOLATION });
    await expect(record(service, BookingChannelEvent.VIEW)).rejects.toMatchObject({ status: 404 });
  });

  it('loads totals of the whole channel in batches with bookings by location', async () => {
    const { service, db, bookings } = fixture();
    const relation = kind === 'page' ? 'bookingPageId' : 'bookingWidgetId';
    stats(db).findMany.mockResolvedValue([
      { [key]: 'first', views: 20, formOpens: 7, branchSelects: 2 },
    ]);
    bookings.countCreatedByChannelLocations.mockResolvedValue([
      { [relation]: 'first', locationId: 'a', _count: { _all: 3 } },
      { [relation]: 'first', locationId: 'b', _count: { _all: 2 } },
      { [relation]: 'second', locationId: 'a', _count: { _all: 1 } },
    ]);
    const ids = ['first', 'second', 'third'];
    const result =
      kind === 'page' ? await service.forPages(ids) : await service.forWidgets(ids);
    expect(result.get('first')).toEqual({
      views: 20,
      formOpens: 7,
      branchSelects: 2,
      bookings: 5,
      byLocation: [
        { locationId: 'a', bookings: 3 },
        { locationId: 'b', bookings: 2 },
      ],
    });
    expect(result.get('second')).toMatchObject({ views: 0, bookings: 1 });
    expect(result.get('third')).toEqual({
      views: 0,
      formOpens: 0,
      branchSelects: 0,
      bookings: 0,
      byLocation: [],
    });
    expect(stats(db).findMany).toHaveBeenCalledExactlyOnceWith({ where: { [key]: { in: ids } } });
    expect(bookings.countCreatedByChannelLocations).toHaveBeenCalledExactlyOnceWith(
      kind === 'page' ? ids : [],
      kind === 'widget' ? ids : [],
    );
  });
});

it('does no queries for empty lists', async () => {
  const { service, db, bookings } = fixture();
  expect(await service.forPages([])).toEqual(new Map());
  expect(await service.forWidgets([])).toEqual(new Map());
  expect(db.bookingPageStats.findMany).not.toHaveBeenCalled();
  expect(db.bookingWidgetStats.findMany).not.toHaveBeenCalled();
  expect(bookings.countCreatedByChannelLocations).not.toHaveBeenCalled();
});
