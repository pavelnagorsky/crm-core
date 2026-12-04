import { AuditEvent, LoyaltyAccountStatus } from '@prisma/client';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { CertificateExpired } from '../../loyalty/events/loyalty.events.js';
import { LOYALTY_SYSTEM_ACTOR_NAME } from '../../loyalty/constants/loyalty.constants.js';
import {
  certificateAccount,
  certificateRow,
  d,
} from '../testing/certificate.factory.js';
import { CertificateExpiryService } from './certificate-expiry.service.js';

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
  const tx = {
    loyaltyAccount: {
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) =>
        certificateRow({ ...accounts.get(where.id) }),
      ),
    },
  };
  const db = {
    $transaction: vi.fn(async (run: (client: typeof tx) => unknown) => run(tx)),
    loyaltyAccount: {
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
            .map((id) => ({ id }));
        },
      ),
    },
  };
  const loyalty = {
    accountDay: vi.fn(() => '2026-11-20'),
    lockAccounts: vi.fn(
      async (_tx: unknown, ids: string[]) =>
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
  };
  const notices = {
    expiring: vi.fn().mockResolvedValue({ sms: true, email: false }),
  };
  const events = { publish: vi.fn() };
  const service = new CertificateExpiryService(
    db as never,
    loyalty as never,
    notices as never,
    events as never,
  );
  return { service, db, tx, loyalty, notices, events };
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
    expect(loyalty.expire).toHaveBeenCalledWith(expect.anything(), 'a1', {
      occurredAt: new Date('2026-11-10T21:00:00Z'),
      actor: { name: LOYALTY_SYSTEM_ACTOR_NAME, role: AuditActorRole.SYSTEM },
    });
    const [, type, data, event, before, actor, payload] =
      events.publish.mock.calls[0];
    expect(type).toBe(CertificateExpired);
    expect(data).toEqual({ accountId: 'a1' });
    expect(event).toBe(AuditEvent.CERTIFICATE_EXPIRED);
    expect(before.id).toBe('a1');
    expect(actor.role).toBe(AuditActorRole.SYSTEM);
    expect(payload.changes[0]).toEqual({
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
    loyalty.accountDay.mockReturnValue('2026-11-20');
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

  it('warns the client under the lock of the certificate, in the transaction', async () => {
    const { service, notices, tx, loyalty } = setup({ warn: [soon('a1')] });
    const result = await service.runOnce(NOON_MINSK);
    expect(result).toEqual({ expired: 0, used: 0, notified: 1 });
    expect(loyalty.lockAccounts).toHaveBeenCalledWith(tx, ['a1']);
    expect(notices.expiring).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'a1' }),
      tx,
    );
  });

  it('asks for ACTIVE certificates with a client and a balance, within 14 days, in zones past 12:00', async () => {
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
    });
  });

  it('does not warn before 12:00 of the zone', async () => {
    const { service, notices, db } = setup({ warn: [soon('a1')] });
    expect(await service.runOnce(MORNING_MINSK)).toEqual({
      expired: 0,
      used: 0,
      notified: 0,
    });
    expect(notices.expiring).not.toHaveBeenCalled();
    expect(
      db.loyaltyAccount.findMany.mock.calls.some(
        ([args]) => args.where.balance,
      ),
    ).toBe(false);
  });

  it('counts a certificate once, whichever channel went; none went: not counted', async () => {
    const { service, notices } = setup({ warn: [soon('a1'), soon('a2')] });
    notices.expiring
      .mockResolvedValueOnce({ sms: false, email: true })
      .mockResolvedValueOnce({ sms: false, email: false });
    expect((await service.runOnce(NOON_MINSK)).notified).toBe(1);
  });

  it('skips a certificate that lost its client, its balance or its ACTIVE status before the lock', async () => {
    const { service, notices } = setup({
      warn: [
        soon('nobody', { clientId: null }),
        soon('empty', { balance: d('0.00') }),
        soon('voided', { status: LoyaltyAccountStatus.VOIDED }),
      ],
    });
    expect((await service.runOnce(NOON_MINSK)).notified).toBe(0);
    expect(notices.expiring).not.toHaveBeenCalled();
  });

  it('a failing notice is logged and the next certificate still gets its own', async () => {
    const { service, notices } = setup({ warn: [soon('a1'), soon('a2')] });
    notices.expiring
      .mockRejectedValueOnce(new Error('queue down'))
      .mockResolvedValueOnce({ sms: true, email: true });
    expect((await service.runOnce(NOON_MINSK)).notified).toBe(1);
  });
});

describe('run (the cron entry)', () => {
  it('never throws: an error is logged, the next hour tries again', async () => {
    const { service, db } = setup();
    db.loyaltyAccount.groupBy.mockRejectedValue(new Error('db down'));
    await expect(service.run()).resolves.toBeUndefined();
  });
});
