import { ServiceStatus, StaffKind, StaffStatus } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { StaffScheduleEnding } from '../events/staff.events.js';
import { StaffScheduleEndingCron } from './staff-schedule-ending.cron.js';

interface Row {
  id: string;
  userId: string | null;
  name: string;
  locationId: string;
  location: { timezone: string };
  shifts: { date: Date }[];
}

function member(
  id: string,
  lastShift: string | null,
  overrides: Partial<Row> = {},
): Row {
  return {
    id,
    userId: `user-${id}`,
    name: `Мастер ${id}`,
    locationId: 'loc-minsk',
    location: { timezone: 'Europe/Minsk' },
    shifts: lastShift ? [{ date: new Date(`${lastShift}T00:00:00Z`) }] : [],
    ...overrides,
  };
}

function setup(rows: Row[]) {
  const tx = { marker: 'tx' };
  const db = {
    staff: { findMany: vi.fn().mockResolvedValue(rows) },
    $transaction: vi.fn(async (cb: (t: typeof tx) => unknown) => cb(tx)),
  };
  const publisher = { publish: vi.fn().mockResolvedValue('event-1') };
  const cron = new StaffScheduleEndingCron(testDb(db), publisher as never);
  return { cron, db, tx, publisher };
}

describe('StaffScheduleEndingCron', () => {
  // 10:00 on 4 Dec in Minsk (UTC+3).
  const minsk10 = new Date('2026-12-04T07:00:00Z');

  it('reads active masters with active services and a shift near the 7th day', async () => {
    const { cron, db } = setup([]);
    await cron.announce(minsk10);
    const { where, select } = db.staff.findMany.mock.calls[0][0];
    expect(where).toMatchObject({
      status: StaffStatus.ACTIVE,
      kind: StaffKind.PERSON,
      location: { deletedAt: null, brand: { deletedAt: null } },
      staffServices: { some: { service: { status: ServiceStatus.ACTIVE } } },
      shifts: {
        some: {
          date: {
            gte: new Date('2026-12-09T00:00:00Z'),
            lte: new Date('2026-12-13T00:00:00Z'),
          },
        },
      },
    });
    expect(select.shifts).toEqual({
      orderBy: { date: 'desc' },
      take: 1,
      select: { date: true },
    });
  });

  it('publishes one event per location with masters whose last shift is 7 days ahead', async () => {
    const { cron, publisher } = setup([
      member('olga', '2026-12-11'),
      // Works after the 7th day.
      member('ivan', '2026-12-12'),
      member('dmitry', '2026-12-11', { userId: null }),
      member('other', '2026-12-11', { locationId: 'loc-2' }),
    ]);

    await expect(cron.announce(minsk10)).resolves.toBe(2);

    expect(publisher.publish).toHaveBeenCalledWith(StaffScheduleEnding, {
      locationId: 'loc-minsk',
      actor: SYSTEM_ACTOR,
      data: {
        staff: [
          {
            staffId: 'olga',
            userId: 'user-olga',
            name: 'Мастер olga',
            lastShiftDay: '2026-12-11',
          },
          {
            staffId: 'dmitry',
            userId: null,
            name: 'Мастер dmitry',
            lastShiftDay: '2026-12-11',
          },
        ],
      },
    });
    expect(publisher.publish.mock.calls[1][1].locationId).toBe('loc-2');
  });

  it('announces only in the 10:00 hour of the location', async () => {
    const { cron, publisher } = setup([member('olga', '2026-12-11')]);
    await expect(cron.announce(new Date('2026-12-04T06:00:00Z'))).resolves.toBe(
      0,
    );
    await expect(cron.announce(new Date('2026-12-04T08:00:00Z'))).resolves.toBe(
      0,
    );
    expect(publisher.publish).not.toHaveBeenCalled();
  });

  it('counts days by the location clock', async () => {
    // 10:00 on 5 Dec in Tokyo (UTC+9) is still 4 Dec in UTC.
    const { cron, publisher } = setup([
      member('aki', '2026-12-12', {
        locationId: 'loc-tokyo',
        location: { timezone: 'Asia/Tokyo' },
      }),
    ]);
    await expect(cron.announce(new Date('2026-12-05T01:00:00Z'))).resolves.toBe(
      1,
    );
    expect(publisher.publish.mock.calls[0][1].data.staff[0].lastShiftDay).toBe(
      '2026-12-12',
    );
  });

  it('publishes nothing when no schedule ends in 7 days', async () => {
    const { cron, db, publisher } = setup([
      member('soon', '2026-12-10'),
      member('none', null),
    ]);
    await expect(cron.announce(minsk10)).resolves.toBe(0);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(publisher.publish).not.toHaveBeenCalled();
  });
});
