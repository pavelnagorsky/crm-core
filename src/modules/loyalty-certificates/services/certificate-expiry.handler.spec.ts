/**
 * The certificate handler in the expiry job (`LoyaltyExpiryJob`): the contract of the hourly
 * certificate expiry and expiring notices.
 */
import { AuditEvent, LoyaltyAccountStatus, LoyaltyAccountType } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { RecordingPublisher } from '../../domain-events/testing/recording-publisher.js';
import {
  CertificateExpired,
  CertificateExpiring,
} from '../../loyalty/events/loyalty.events.js';
import { LOYALTY_SYSTEM_ACTOR_NAME } from '../../loyalty/constants/loyalty.constants.js';
import { certificateAccount, d } from '../testing/certificate.factory.js';
import { CertificatesExpiring } from '../events/loyalty-certificates.events.js';
import { AccountPublication } from '../../loyalty-cabinet/interfaces/account-publication.interface.js';
import { LoyaltyExpiryJob } from '../../loyalty-cabinet/jobs/loyalty-expiry.job.js';
import { CertificateExpiryHandler } from './certificate-expiry.handler.js';
import { AUTOMATIC_BRAND_WHERE } from '../../../shared/database/fragments/active-business.where.js';

// 2026-11-20 09:00 UTC is 12:00 in Minsk.
const NOON_MINSK = new Date('2026-11-20T09:00:00Z');
const MORNING_MINSK = new Date('2026-11-20T08:59:00Z');

type Account = ReturnType<typeof certificateAccount>;

function setup(options: { expire?: Account[]; warn?: Account[] } = {}) {
  const expireIds = (options.expire ?? []).map((account) => account.id);
  const warnIds = (options.warn ?? []).map((account) => account.id);
  const accounts = new Map(
    [...(options.expire ?? []), ...(options.warn ?? [])].map((account) => [
      account.id,
      account,
    ]),
  );
  const tx = { marker: 'tx' };
  const db = {
    $transaction: vi.fn(async (run: (client: typeof tx) => unknown) => run(tx)),
    loyaltyAccount: {
      fields: { validUntil: 'validUntil-ref' },
      groupBy: vi.fn().mockResolvedValue([{ timezone: 'Europe/Minsk' }]),
      // The notice query is the one with a balance condition; both honour the id cursor.
      findMany: vi.fn(
        async ({
          where,
          take,
        }: {
          where: { balance?: unknown; id?: { gt: string } };
          take: number;
        }) => {
          const ids = where.balance ? warnIds : expireIds;
          const after = where.id?.gt;
          return ids
            .filter((id) => !after || id > after)
            .slice(0, take)
            .map((id) => ({
              id,
              soldLocationId: accounts.get(id)!.soldLocationId,
              currency: accounts.get(id)!.currency,
            }));
        },
      ),
    },
  };
  const loyalty = {
    lockAccounts: vi.fn(
      async (ids: string[]) =>
        new Map(
          ids.flatMap((id) =>
            accounts.has(id) ? [[id, accounts.get(id)!] as const] : [],
          ),
        ),
    ),
    expire: vi.fn(async () => ({
      account: certificateAccount(),
      changed: true,
    })),
    markExpiringNotice: vi.fn(async () => undefined),
  };
  const events = { publish: vi.fn() };
  const published = new RecordingPublisher();
  const handler = new CertificateExpiryHandler(
    loyalty as never,
    events as never,
    published.publisher,
  );
  const job = new LoyaltyExpiryJob(testDb(db), loyalty as never, [handler]);
  // The certificate part of one run of the expiry job.
  const service = {
    runOnce: async (now: Date) => {
      const { started, ...rest } = (await job.runOnce(now)).get(
        LoyaltyAccountType.CERTIFICATE,
      )!;
      expect(started).toBe(0);
      return rest;
    },
    run: () => job.run(),
  };
  return { service, db, tx, loyalty, events, published };
}

const account = (id: string, overrides: Partial<Account> = {}) =>
  certificateAccount({
    id,
    clientId: 'c1',
    validUntil: new Date('2026-11-10T00:00:00Z'),
    balance: d('35.00'),
    ...overrides,
  });

describe('expiry of passed certificates', () => {
  it('writes EXPIRE at the start of the day after the last day, in the account zone, by the system', async () => {
    const { service, loyalty, events } = setup({ expire: [account('a1')] });
    const result = await service.runOnce(NOON_MINSK);
    expect(result).toEqual({ expired: 1, used: 0, notified: 0 });
    // Last day 10.11, so it burns at 11.11 00:00 in Minsk (+3) = 10.11 21:00 UTC.
    expect(loyalty.expire).toHaveBeenCalledWith('CERTIFICATE', 'a1', {
      occurredAt: new Date('2026-11-10T21:00:00Z'),
      actor: { name: LOYALTY_SYSTEM_ACTOR_NAME, role: AuditActorRole.SYSTEM },
    });
    const [before, actor, publication] = events.publish.mock.calls[0] as [
      { id: string },
      { role: AuditActorRole },
      AccountPublication,
    ];
    expect(publication.type).toBe(CertificateExpired);
    expect(publication.data).toEqual({ accountId: 'a1' });
    expect(publication.audit?.eventType).toBe(AuditEvent.CERTIFICATE_EXPIRED);
    const payload = publication.audit!.payload;
    expect(before.id).toBe('a1');
    expect(actor.role).toBe(AuditActorRole.SYSTEM);
    expect(payload.changes?.[0]).toEqual({
      field: 'balance',
      from: '35.00',
      to: '0.00',
    });
  });

  it('an account with nothing left becomes USED: counted apart, no audit entry', async () => {
    const { service, events } = setup({
      expire: [account('a1', { balance: d('0.00') })],
    });
    expect(await service.runOnce(NOON_MINSK)).toEqual({
      expired: 0,
      used: 1,
      notified: 0,
    });
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('looks only at ACTIVE certificates whose last day is before today in their own zone', async () => {
    const { service, db } = setup({ expire: [account('a1')] });
    await service.runOnce(NOON_MINSK);
    const where = db.loyaltyAccount.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({
      type: 'CERTIFICATE',
      status: LoyaltyAccountStatus.ACTIVE,
      OR: [
        {
          timezone: 'Europe/Minsk',
          validUntil: { lt: new Date('2026-11-20T00:00:00Z') },
        },
      ],
    });
  });

  it('an account extended or used up before its lock is left alone', async () => {
    const { service, loyalty, events } = setup({
      expire: [
        account('extended', { validUntil: new Date('2026-12-31T00:00:00Z') }),
        account('used', { status: LoyaltyAccountStatus.USED }),
      ],
    });
    expect(await service.runOnce(NOON_MINSK)).toEqual({
      expired: 0,
      used: 0,
      notified: 0,
    });
    expect(loyalty.expire).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('one that fails is skipped and the rest go on', async () => {
    const { service, loyalty } = setup({
      expire: [account('a1'), account('a2'), account('a3')],
    });
    loyalty.expire
      .mockRejectedValueOnce(new Error('deadlock'))
      .mockResolvedValue({ account: certificateAccount(), changed: true });
    expect(await service.runOnce(NOON_MINSK)).toEqual({
      expired: 2,
      used: 0,
      notified: 0,
    });
    expect(loyalty.expire).toHaveBeenCalledTimes(3);
  });

  it('goes through batches by id until none is left', async () => {
    const many = Array.from({ length: 250 }, (_, index) =>
      account(`a${String(index).padStart(4, '0')}`),
    );
    const { service, loyalty, db } = setup({ expire: many });
    expect((await service.runOnce(NOON_MINSK)).expired).toBe(250);
    expect(loyalty.expire).toHaveBeenCalledTimes(250);
    // 100 + 100 + 50, then the empty one that ends the loop.
    expect(
      db.loyaltyAccount.findMany.mock.calls.filter(
        ([args]) => !args.where.balance,
      ),
    ).toHaveLength(4);
  });

  it('nothing ACTIVE at all: nothing is queried', async () => {
    const { service, db } = setup();
    db.loyaltyAccount.groupBy.mockResolvedValue([]);
    expect(await service.runOnce(NOON_MINSK)).toEqual({
      expired: 0,
      used: 0,
      notified: 0,
    });
    expect(db.loyaltyAccount.findMany).not.toHaveBeenCalled();
  });
});

describe('expiring notices', () => {
  const soon = (id: string, overrides: Partial<Account> = {}) =>
    account(id, { validUntil: new Date('2026-12-01T00:00:00Z'), ...overrides });

  it('marks the last day and publishes loyalty.certificate-expiring under the lock, in the transaction', async () => {
    const { service, tx, loyalty, published } = setup({ warn: [soon('a1')] });
    const result = await service.runOnce(NOON_MINSK);
    expect(result).toEqual({ expired: 0, used: 0, notified: 1 });
    expect(loyalty.lockAccounts).toHaveBeenCalledWith(['a1']);
    expect(loyalty.markExpiringNotice).toHaveBeenCalledWith(
      'a1',
      new Date('2026-12-01T00:00:00Z'),
    );
    const event = published.expectPublished(CertificateExpiring, {
      accountId: 'a1',
      balance: '35.00',
      validUntil: '2026-12-01',
    });
    expect(event.tx).toBe(tx);
    expect(event.input).toMatchObject({
      brandId: 'brand',
      locationId: 'l1',
      subject: { type: 'LOYALTY_ACCOUNT', id: 'a1' },
      actor: { role: AuditActorRole.SYSTEM },
    });
  });

  it('asks for ACTIVE certificates with a client and a balance, within 14 days, in zones past 12:00, not told about this last day', async () => {
    const { service, db } = setup({ warn: [soon('a1')] });
    await service.runOnce(NOON_MINSK);
    const where = db.loyaltyAccount.findMany.mock.calls.find(
      ([args]) => args.where.balance,
    )![0].where;
    expect(where).toMatchObject({
      type: 'CERTIFICATE',
      clientId: { not: null },
      balance: { gt: 0 },
      status: LoyaltyAccountStatus.ACTIVE,
      OR: [
        {
          timezone: 'Europe/Minsk',
          validUntil: { lte: new Date('2026-12-04T00:00:00Z') },
        },
      ],
      AND: [
        {
          OR: [
            { expiringNoticeFor: null },
            { NOT: { expiringNoticeFor: { equals: expect.anything() } } },
          ],
        },
        { brand: AUTOMATIC_BRAND_WHERE },
      ],
    });
  });

  it('does not warn before 12:00 of the zone', async () => {
    const { service, db, published } = setup({ warn: [soon('a1')] });
    expect(await service.runOnce(MORNING_MINSK)).toEqual({
      expired: 0,
      used: 0,
      notified: 0,
    });
    published.expectNotPublished();
    expect(
      db.loyaltyAccount.findMany.mock.calls.some(
        ([args]) => args.where.balance,
      ),
    ).toBe(false);
  });

  it('a certificate already told about its current last day is a no-op on a rerun', async () => {
    const told = soon('a1', {
      expiringNoticeFor: new Date('2026-12-01T00:00:00Z'),
    });
    const { service, loyalty, published } = setup({ warn: [told] });
    expect((await service.runOnce(NOON_MINSK)).notified).toBe(0);
    expect(loyalty.markExpiringNotice).not.toHaveBeenCalled();
    published.expectNotPublished();
  });

  it('a last day moved by an extension is told again', async () => {
    const extended = soon('a1', {
      expiringNoticeFor: new Date('2026-11-25T00:00:00Z'),
    });
    const { service, published } = setup({ warn: [extended] });
    expect((await service.runOnce(NOON_MINSK)).notified).toBe(1);
    published.expectPublished(CertificateExpiring, { validUntil: '2026-12-01' });
  });

  it('skips a certificate that lost its client, its balance or its ACTIVE status before the lock', async () => {
    const { service, loyalty, published } = setup({
      warn: [
        soon('nobody', { clientId: null }),
        soon('empty', { balance: d('0.00') }),
        soon('voided', { status: LoyaltyAccountStatus.VOIDED }),
      ],
    });
    expect((await service.runOnce(NOON_MINSK)).notified).toBe(0);
    expect(loyalty.markExpiringNotice).not.toHaveBeenCalled();
    published.expectNotPublished();
  });

  it('a failing mark rolls back its location, which is retried certificate by certificate', async () => {
    const { service, loyalty, published } = setup({
      warn: [soon('a1'), soon('a2')],
    });
    loyalty.markExpiringNotice
      .mockRejectedValueOnce(new Error('deadlock'))
      .mockRejectedValueOnce(new Error('deadlock'))
      .mockResolvedValue(undefined);
    expect((await service.runOnce(NOON_MINSK)).notified).toBe(1);
    const summaries = published.published.filter(
      (event) => event.type === CertificatesExpiring.type,
    );
    expect(summaries.map((event) => event.input.data)).toEqual([
      expect.objectContaining({ count: 1 }),
    ]);
  });

  it('publishes one summary per sale location in the transaction of the marks', async () => {
    const { service, tx, published } = setup({
      warn: [
        soon('a1', { balance: d('35.00') }),
        soon('a2', {
          balance: d('15.50'),
          validUntil: new Date('2026-12-03T00:00:00Z'),
        }),
        soon('b1', { soldLocationId: 'l2', balance: d('20.00') }),
      ],
    });
    expect((await service.runOnce(NOON_MINSK)).notified).toBe(3);
    const summary = published.expectPublished(CertificatesExpiring, {
      count: 2,
      balance: '50.50',
      currency: 'BYN',
      until: '2026-12-03',
    });
    expect(summary.tx).toBe(tx);
    expect(summary.input).toMatchObject({
      locationId: 'l1',
      actor: { name: LOYALTY_SYSTEM_ACTOR_NAME, role: AuditActorRole.SYSTEM },
    });
    published.expectPublished(CertificatesExpiring, {
      count: 1,
      balance: '20.00',
      until: '2026-12-01',
    });
  });
});

describe('run (the cron entry)', () => {
  it('never throws: an error is logged, the next hour tries again', async () => {
    const { service, db } = setup();
    db.loyaltyAccount.groupBy.mockRejectedValue(new Error('db down'));
    await expect(service.run()).resolves.toBeUndefined();
  });
});
