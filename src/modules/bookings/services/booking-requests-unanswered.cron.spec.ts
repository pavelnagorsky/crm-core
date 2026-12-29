import { BookingStatus } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { BookingRequestsUnanswered } from '../events/booking.events.js';
import { UnansweredRequestCandidate } from '../interfaces/unanswered-request-candidate.interface.js';
import { BookingRequestsUnansweredCron } from './booking-requests-unanswered.cron.js';

const MINSK = 'Europe/Minsk';
const KOLKATA = 'Asia/Kolkata';

function request(
  id: string,
  startAt: string,
  overrides: Partial<UnansweredRequestCandidate> = {},
): UnansweredRequestCandidate {
  return {
    id,
    locationId: 'loc-minsk',
    startAt: new Date(startAt),
    clientFirstName: 'Анна',
    clientLastName: 'Котова',
    items: [{ staff: { userId: 'user-1' } }],
    location: { timezone: MINSK },
    ...overrides,
  };
}

function setup(candidates: UnansweredRequestCandidate[]) {
  const tx = { marker: 'tx' };
  const db = {
    booking: { findMany: vi.fn().mockResolvedValue(candidates) },
    $transaction: vi.fn(async (cb: (t: typeof tx) => unknown) => cb(tx)),
  };
  const publisher = { publish: vi.fn().mockResolvedValue('event-1') };
  const cron = new BookingRequestsUnansweredCron(
    testDb(db),
    publisher as never,
  );
  return { cron, db, tx, publisher };
}

describe('BookingRequestsUnansweredCron', () => {
  // 22:00 in Minsk (UTC+3).
  const minsk22 = new Date('2026-12-04T19:00:00Z');

  it('selects started PENDING requests of active locations', async () => {
    const { cron, db } = setup([]);
    await cron.announce(minsk22);
    const { where } = db.booking.findMany.mock.calls[0][0];
    expect(where).toMatchObject({
      status: BookingStatus.PENDING,
      startAt: { lte: minsk22 },
      deletedAt: null,
      location: { deletedAt: null, brand: { deletedAt: null } },
    });
  });

  it('publishes one event per location with the requests of the day that started by 22:00', async () => {
    const { cron, publisher } = setup([
      // 19:00 local.
      request('late', '2026-12-04T16:00:00Z', {
        items: [
          { staff: { userId: 'user-2' } },
          { staff: { userId: 'user-2' } },
          { staff: { userId: null } },
        ],
      }),
      // 10:00 local.
      request('early', '2026-12-04T07:00:00Z'),
      // Starts exactly at 22:00.
      request('edge', '2026-12-04T19:00:00Z', {
        clientFirstName: 'Олег',
        clientLastName: '',
      }),
      // Yesterday.
      request('yesterday', '2026-12-03T20:00:00Z'),
    ]);

    await expect(cron.announce(minsk22)).resolves.toBe(1);

    expect(publisher.publish).toHaveBeenCalledTimes(1);
    expect(publisher.publish).toHaveBeenCalledWith(BookingRequestsUnanswered, {
      locationId: 'loc-minsk',
      actor: SYSTEM_ACTOR,
      data: {
        day: '2026-12-04',
        requests: [
          {
            bookingId: 'early',
            staffUserIds: ['user-1'],
            clientName: 'Анна К.',
            startAt: '2026-12-04T07:00:00.000Z',
          },
          {
            bookingId: 'late',
            staffUserIds: ['user-2'],
            clientName: 'Анна К.',
            startAt: '2026-12-04T16:00:00.000Z',
          },
          {
            bookingId: 'edge',
            staffUserIds: ['user-1'],
            clientName: 'Олег',
            startAt: '2026-12-04T19:00:00.000Z',
          },
        ],
      },
    });
  });

  it('skips locations outside their 22:00 hour', async () => {
    const { cron, publisher } = setup([request('r1', '2026-12-04T07:00:00Z')]);
    // 21:00 and 23:00 in Minsk: the event goes out once, in the 22:00 run.
    await expect(cron.announce(new Date('2026-12-04T18:00:00Z'))).resolves.toBe(
      0,
    );
    await expect(cron.announce(new Date('2026-12-04T20:00:00Z'))).resolves.toBe(
      0,
    );
    expect(publisher.publish).not.toHaveBeenCalled();
  });

  it('uses the location clock with a half-hour offset', async () => {
    // 22:30 in Kolkata (UTC+5:30); 22:00 there is 16:30Z.
    const now = new Date('2026-12-04T17:00:00Z');
    const kolkata = {
      locationId: 'loc-kolkata',
      location: { timezone: KOLKATA },
    };
    const { cron, publisher } = setup([
      request('before', '2026-12-04T16:30:00Z', kolkata),
      request('after', '2026-12-04T16:45:00Z', kolkata),
      // Minsk is at 20:00 now.
      request('minsk', '2026-12-04T07:00:00Z'),
    ]);

    await expect(cron.announce(now)).resolves.toBe(1);
    const [, input] = publisher.publish.mock.calls[0];
    expect(input.locationId).toBe('loc-kolkata');
    expect(input.data.day).toBe('2026-12-04');
    expect(
      input.data.requests.map((r: { bookingId: string }) => r.bookingId),
    ).toEqual(['before']);
  });

  it('publishes nothing when there are no requests of the day', async () => {
    const empty = setup([]);
    await expect(empty.cron.announce(minsk22)).resolves.toBe(0);
    expect(empty.db.$transaction).not.toHaveBeenCalled();

    const yesterday = setup([request('old', '2026-12-03T18:00:00Z')]);
    await expect(yesterday.cron.announce(minsk22)).resolves.toBe(0);
    expect(yesterday.publisher.publish).not.toHaveBeenCalled();
  });

  it('a failed location does not stop the others', async () => {
    const other = { locationId: 'loc-2' };
    const { cron, publisher } = setup([
      request('r1', '2026-12-04T07:00:00Z'),
      request('r2', '2026-12-04T07:00:00Z', other),
    ]);
    publisher.publish.mockRejectedValueOnce(new Error('db down'));
    await expect(cron.announce(minsk22)).resolves.toBe(1);
    expect(publisher.publish).toHaveBeenCalledTimes(2);
  });
});
