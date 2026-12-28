import { StaffKind } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { GuestVisit } from '../../bookings/interfaces/guest-visit.type.js';
import { GuestVisitContext } from '../interfaces/guest-visit-context.interface.js';
import { limitedTo, pastVisit, upcomingVisit } from './guest-visit.rules.js';

const NOW = new Date('2026-12-28T09:00:00Z');

function item(over: Partial<GuestVisit['items'][number]> = {}) {
  return {
    serviceId: 'cut',
    staffId: 'olga',
    serviceTitle: 'Стрижка',
    staffName: 'Ольга',
    staffKind: StaffKind.PERSON,
    serviceDuration: 60,
    clientShare: true,
    people: 1,
    startAt: new Date('2026-12-29T15:00:00Z'),
    customPrice: null,
    chargedPrice: MoneyUtils.decimal(45),
    abonementCounterId: null,
    service: { imageFile: null },
    ...over,
  };
}

function visit(over: Partial<GuestVisit> = {}): GuestVisit {
  return {
    id: 'v1',
    locationId: 'l1',
    status: 'CONFIRMED',
    startAt: new Date('2026-12-29T15:00:00Z'),
    endAt: new Date('2026-12-29T16:15:00Z'),
    deletedAt: null,
    partySize: 1,
    items: [item()],
    ...over,
  };
}

const past = (over: Partial<GuestVisit> = {}) =>
  visit({
    status: 'COMPLETED',
    startAt: new Date('2026-12-20T15:00:00Z'),
    endAt: new Date('2026-12-20T16:00:00Z'),
    ...over,
  });

function context(over: Partial<GuestVisitContext> = {}): GuestVisitContext {
  return {
    location: {
      clientChangesEnabled: true,
      clientChangeNoticeMinutes: 60,
      reviewsEnabled: true,
    },
    shown: { showStaff: true, showResources: false },
    bookingPath: 'lokon',
    bookableServiceIds: new Set(['cut']),
    isReviewed: false,
    now: NOW,
    tokenOf: (id) => `key-${id}`,
    ...over,
  };
}

describe('upcomingVisit', () => {
  it('shows the visit without the preparation after it, with its key', () => {
    expect(upcomingVisit(visit(), context())).toEqual({
      id: 'v1',
      locationId: 'l1',
      status: 'CONFIRMED',
      startAt: new Date('2026-12-29T15:00:00Z'),
      endAt: new Date('2026-12-29T16:00:00Z'),
      partySize: 1,
      items: [
        {
          serviceId: 'cut',
          staffId: 'olga',
          serviceTitle: 'Стрижка',
          staffName: 'Ольга',
          staffKind: 'PERSON',
          serviceDuration: 60,
          clientShare: true,
          people: 1,
          imageUrl: null,
          byAbonement: false,
        },
      ],
      total: '45.00',
      canChange: true,
      changesUntil: new Date('2026-12-29T14:00:00Z'),
      manageToken: 'key-v1',
    });
  });

  it('sums the lines and marks those by an abonement', () => {
    const shown = upcomingVisit(
      visit({
        items: [
          item({ customPrice: MoneyUtils.decimal(40) }),
          item({
            abonementCounterId: 'c1',
            chargedPrice: MoneyUtils.decimal(0),
          }),
        ],
      }),
      context(),
    );
    expect(shown.total).toBe('40.00');
    expect(shown.items.map((line) => line.byAbonement)).toEqual([false, true]);
  });

  it('closes changes by the deadline and after the start', () => {
    const late = context({ now: new Date('2026-12-29T14:30:00Z') });
    expect(upcomingVisit(visit(), late).canChange).toBe(false);
    const running = context({ now: new Date('2026-12-29T15:10:00Z') });
    expect(upcomingVisit(visit(), running)).toMatchObject({
      canChange: false,
      changesUntil: null,
    });
  });

  it('names nobody the booking page hides', () => {
    const lines = [item(), item({ staffKind: StaffKind.RESOURCE })];
    const names = (shown: GuestVisitContext['shown']) =>
      upcomingVisit(visit({ items: lines }), context({ shown })).items.map(
        (line) => line.staffName,
      );
    expect(names({ showStaff: true, showResources: false })).toEqual([
      'Ольга',
      null,
    ]);
    expect(names({ showStaff: false, showResources: true })).toEqual([
      null,
      'Ольга',
    ]);
  });
});

describe('pastVisit', () => {
  it('has no money', () => {
    const shown = JSON.stringify(pastVisit(past(), context()));
    expect(shown).not.toMatch(/45|price|total/i);
  });

  it('can be booked again while the location is open and every service is there', () => {
    expect(pastVisit(past(), context()).rebookPath).toBe('lokon');
    expect(
      pastVisit(past(), context({ bookingPath: null })).rebookPath,
    ).toBeNull();
    const two = past({ items: [item(), item({ serviceId: 'gone' })] });
    expect(pastVisit(two, context()).rebookPath).toBeNull();
  });

  it('can be rated for 14 days, once, while reviews are on', () => {
    const token = (over: Partial<GuestVisitContext>) =>
      pastVisit(past(), context(over)).reviewToken;
    expect(token({})).toBe('key-v1');
    expect(token({ isReviewed: true })).toBeNull();
    expect(token({ now: new Date('2027-01-03T16:00:00Z') })).toBeNull();
    expect(
      token({ location: { ...context().location, reviewsEnabled: false } }),
    ).toBeNull();
  });
});

describe('limitedTo', () => {
  it('is null for every location, else those in their order', () => {
    expect(limitedTo(['b', 'a'], ['a', 'b'])).toBeNull();
    expect(limitedTo(['c', 'a'], ['a', 'b', 'c'])).toEqual(['a', 'c']);
  });
});
