/** The abonement handler in the expiry job (`LoyaltyExpiryJob`): the reminders of a term that ends soon. */
import { LoyaltyAccountStatus, LoyaltyAccountType } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { RecordingPublisher } from '../../domain-events/testing/recording-publisher.js';
import {
  AbonementExpiring,
  AbonementsExpiring,
} from '../events/abonement.events.js';
import { abonementAccount, d } from '../testing/abonement.factory.js';
import { LoyaltyExpiryJob } from '../../loyalty-cabinet/jobs/loyalty-expiry.job.js';
import { AbonementExpiryHandler } from './abonement-expiry.handler.js';
import { AUTOMATIC_BRAND_WHERE } from '../../../shared/database/fragments/active-business.where.js';

/** 12:30 in Minsk on 4 Dec; the abonements end on 15 Dec (11 days ahead). */
const NOW = new Date('2026-12-04T09:30:00Z');

/** `told`: the last day each abonement was already reminded of (`expiringNoticeFor`). */
function setup(told: Record<string, string> = {}) {
  const account = (id: string, balance: string, validUntil: string) =>
    abonementAccount({
      id,
      balance: d(balance),
      validUntil: new Date(`${validUntil}T00:00:00Z`),
      expiringNoticeFor: told[id] ? new Date(`${told[id]}T00:00:00Z`) : null,
    });
  const accounts = [
    account('a1', '3', '2026-12-15'),
    account('a2', '1', '2026-12-15'),
    account('a3', '2', '2026-12-18'),
  ];
  const tx = {
    abonementCounter: {
      findMany: vi.fn(async (..._args: unknown[]) => [
        { id: 'k1', accountId: 'a1', balance: 3 },
        { id: 'k2', accountId: 'a2', balance: 1 },
        { id: 'k3', accountId: 'a3', balance: 2 },
      ]),
    },
  };
  const pages = [accounts.map((row) => ({ id: row.id, soldLocationId: 'l1' })), []];
  const db = {
    $transaction: vi.fn(async (run: (client: typeof tx) => unknown) => run(tx)),
    loyaltyAccount: {
      fields: { validUntil: 'validUntil-ref' },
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
    markExpiringNotice: vi.fn(async (..._args: unknown[]) => undefined),
  };
  const events = new RecordingPublisher();
  const term = { startIfDue: vi.fn(), expireIfDue: vi.fn() };
  // One mock stands for the loyalty facade and the ledger facade.
  const handler = new AbonementExpiryHandler(
    loyalty as never,
    loyalty as never,
    term as never,
    events.publisher,
    testDb(db),
  );
  const job = new LoyaltyExpiryJob(testDb(db), loyalty as never, [handler]);
  // The abonement part of one run of the expiry job.
  const service = {
    runOnce: async (now: Date) => {
      const result = (await job.runOnce(now)).get(LoyaltyAccountType.ABONEMENT)!;
      return { ...result, reminded: result.notified };
    },
  };
  return { service, events, accounts, loyalty, db, tx, term };
}

describe('AbonementExpiryHandler reminders', () => {
  it('reminds of free visits, marks the last day, with one staff summary per sale location', async () => {
    const t = setup();
    const result = await t.service.runOnce(NOW);
    expect(result.reminded).toBe(2);
    expect(t.events.published.map((event) => event.type)).toEqual([
      AbonementExpiring.type,
      AbonementExpiring.type,
      AbonementsExpiring.type,
    ]);
    const reminder = t.events.expectPublished(AbonementExpiring, {
      accountId: 'a1',
      visits: 3,
      validUntil: '2026-12-15',
    });
    expect(reminder.tx).toBe(t.tx);
    expect(reminder.input).toMatchObject({
      locationId: 'l1',
      subject: { type: 'LOYALTY_ACCOUNT', id: 'a1' },
    });
    expect(t.loyalty.markExpiringNotice.mock.calls).toEqual([
      ['a1', new Date('2026-12-15T00:00:00Z')],
      ['a3', new Date('2026-12-18T00:00:00Z')],
    ]);
    t.events.expectPublished(AbonementsExpiring, { count: 2, visits: 5, until: '2026-12-18' });
  });

  it('asks only for abonements not told about their current last day', async () => {
    const t = setup();
    await t.service.runOnce(NOW);
    const where = t.db.loyaltyAccount.findMany.mock.calls.find(
      ([args]) => args.select.soldLocationId,
    )![0] as unknown as { where: Record<string, unknown> };
    expect(where.where.AND).toEqual([
      {
        OR: [
          { expiringNoticeFor: null },
          { NOT: { expiringNoticeFor: { equals: 'validUntil-ref' } } },
        ],
      },
      { brand: AUTOMATIC_BRAND_WHERE },
    ]);
  });

  it('a rerun is a no-op for an abonement already told about this last day; a moved day is told again', async () => {
    const t = setup({ a1: '2026-12-15', a3: '2026-12-10' });
    const result = await t.service.runOnce(NOW);
    expect(result.reminded).toBe(1);
    t.events.expectPublished(AbonementExpiring, { accountId: 'a3', validUntil: '2026-12-18' });
    expect(t.loyalty.markExpiringNotice).toHaveBeenCalledTimes(1);
  });

  it('waits until 12:00 of the account zone', async () => {
    const t = setup();
    const result = await t.service.runOnce(new Date('2026-12-04T08:30:00Z'));
    expect(result.reminded).toBe(0);
    t.events.expectNotPublished();
  });

  it('a closed abonement is not reminded', async () => {
    const t = setup();
    t.accounts[0].status = LoyaltyAccountStatus.USED;
    const result = await t.service.runOnce(NOW);
    expect(result.reminded).toBe(1);
  });
});

describe('AbonementExpiryHandler start and expiry', () => {
  it('starts the terms past their deadline and expires the ended ones, each under its lock', async () => {
    const t = setup();
    const queries: Record<string, unknown>[] = [];
    t.db.loyaltyAccount.findMany.mockImplementation((async (args: {
      select: { soldLocationId?: boolean };
      where?: Record<string, unknown>;
    }) => {
      const where = args.where ?? {};
      if (args.select.soldLocationId || 'id' in where) return [];
      queries.push(where);
      return [{ id: 'a1' }];
    }) as never);
    t.term.startIfDue.mockResolvedValue(true);
    t.accounts[0].validUntil = new Date('2026-12-01T00:00:00Z');
    t.term.expireIfDue.mockResolvedValue(t.accounts[0]);
    const result = await t.service.runOnce(new Date('2026-12-04T08:30:00Z'));
    expect(result).toMatchObject({ started: 1, expired: 1, used: 0 });
    expect(queries[0]).toMatchObject({
      type: 'ABONEMENT',
      status: LoyaltyAccountStatus.ACTIVE,
      validUntil: null,
      OR: [
        {
          timezone: 'Europe/Minsk',
          abonement: { validFrom: null, startDeadline: { lt: new Date('2026-12-04T00:00:00Z') } },
        },
      ],
    });
    expect(queries[1]).toMatchObject({
      type: 'ABONEMENT',
      status: LoyaltyAccountStatus.ACTIVE,
      OR: [{ timezone: 'Europe/Minsk', validUntil: { lt: new Date('2026-12-04T00:00:00Z') } }],
    });
    expect(t.term.expireIfDue).toHaveBeenCalledWith(
      t.accounts[0],
      expect.any(Date),
    );
  });
});
