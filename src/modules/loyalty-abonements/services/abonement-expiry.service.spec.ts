import { LoyaltyAccountStatus } from '@prisma/client';
import {
  AbonementExpiring,
  AbonementsExpiring,
} from '../events/abonement.events.js';
import { abonementAccount, d } from '../testing/abonement.factory.js';
import { AbonementExpiryService } from './abonement-expiry.service.js';

/** 12:30 in Minsk on 4 Dec; the abonements end on 15 Dec (11 days ahead). */
const NOW = new Date('2026-12-04T09:30:00Z');

function setup(remindedBefore: { subjectId: string; data: unknown }[] = []) {
  const accounts = [
    abonementAccount({ id: 'a1', balance: d('3'), validUntil: new Date('2026-12-15T00:00:00Z') }),
    abonementAccount({ id: 'a2', balance: d('1'), validUntil: new Date('2026-12-15T00:00:00Z') }),
    abonementAccount({ id: 'a3', balance: d('2'), validUntil: new Date('2026-12-18T00:00:00Z') }),
  ];
  const tx = {
    abonementCounter: {
      findMany: vi.fn(async (..._args: unknown[]) => [
        { id: 'k1', accountId: 'a1', balance: 3 },
        { id: 'k2', accountId: 'a2', balance: 1 },
        { id: 'k3', accountId: 'a3', balance: 2 },
      ]),
    },
    domainEvent: { findMany: vi.fn(async (..._args: unknown[]) => remindedBefore) },
  };
  const pages = [accounts.map((row) => ({ id: row.id, soldLocationId: 'l1' })), []];
  const db = {
    $transaction: vi.fn(async (run: (client: typeof tx) => unknown) => run(tx)),
    loyaltyAccount: {
      groupBy: vi.fn(async (..._args: unknown[]) => [{ timezone: 'Europe/Minsk' }]),
      findMany: vi.fn(async (args: { select: { soldLocationId?: boolean } }) =>
        args.select.soldLocationId ? (pages.shift() ?? []) : [],
      ),
    },
  };
  const loyalty = {
    lockAccounts: vi.fn(async (..._args: unknown[]) => new Map(accounts.map((row) => [row.id, row]))),
    // a2 has its only visit held by a booking: nothing free to remind of.
    abonementReserve: vi.fn(async (..._args: unknown[]) => ({
      held: [],
      byCounter: new Map([['k2', 1]]),
    })),
  };
  const publisher = { publish: vi.fn() };
  const term = { startIfDue: vi.fn(), expireIfDue: vi.fn() };
  const service = new AbonementExpiryService(
    db as never,
    loyalty as never,
    term as never,
    publisher as never,
  );
  return { service, publisher, accounts };
}

describe('AbonementExpiryService reminders', () => {
  it('reminds of free visits once per last day, with one staff summary per sale location', async () => {
    const t = setup();
    const result = await t.service.runOnce(NOW);
    expect(result.reminded).toBe(2);
    const calls = t.publisher.publish.mock.calls;
    expect(calls.map((call) => call[1])).toEqual([AbonementExpiring, AbonementExpiring, AbonementsExpiring]);
    expect(calls[0][2]).toMatchObject({
      locationId: 'l1',
      subject: { type: 'LOYALTY_ACCOUNT', id: 'a1' },
      data: { accountId: 'a1', visits: 3, validUntil: '2026-12-15' },
    });
    expect(calls[2][2]).toMatchObject({
      locationId: 'l1',
      data: { count: 2, visits: 5, until: '2026-12-18' },
    });
  });

  it('skips the abonements already reminded of this last day', async () => {
    const t = setup([
      { subjectId: 'a1', data: { validUntil: '2026-12-15' } },
      { subjectId: 'a3', data: { validUntil: '2026-12-10' } },
    ]);
    const result = await t.service.runOnce(NOW);
    expect(result.reminded).toBe(1);
    expect(t.publisher.publish.mock.calls[0][2]).toMatchObject({ data: { accountId: 'a3' } });
  });

  it('waits until 12:00 of the account zone', async () => {
    const t = setup();
    const result = await t.service.runOnce(new Date('2026-12-04T08:30:00Z'));
    expect(result.reminded).toBe(0);
    expect(t.publisher.publish).not.toHaveBeenCalled();
  });

  it('a closed abonement is not reminded', async () => {
    const t = setup();
    t.accounts[0].status = LoyaltyAccountStatus.USED;
    const result = await t.service.runOnce(NOW);
    expect(result.reminded).toBe(1);
  });
});
