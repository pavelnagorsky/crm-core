import { LoyaltyAccountStatus, LoyaltyAccountType, Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { LoyaltyExpiryRemindersService } from './loyalty-expiry-reminders.service.js';

const BRAND = 'brand-1';
const ACTOR = { name: 'Анна', role: AuditActorRole.STAFF };

const account = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  brandId: BRAND,
  type: LoyaltyAccountType.CERTIFICATE,
  status: LoyaltyAccountStatus.ACTIVE,
  clientId: `client-${id}`,
  ...over,
});

describe('LoyaltyExpiryRemindersService', () => {
  const stored = new Map<string, { id: string; response: unknown }>();
  const clients = new Map<string, { phone: string | null }>();
  const accounts = new Map<string, ReturnType<typeof account>>();
  const remind = vi.fn();
  const update = vi.fn();

  const tx = {
    client: { findUnique: vi.fn(({ where }) => Promise.resolve(clients.get(where.id) ?? null)) },
    loyaltyAccount: { update },
  };
  const db = {
    $transaction: vi.fn((run: (client: typeof tx) => unknown) => run(tx)),
    loyaltyExpiryReminderRequest: {
      create: vi.fn(({ data }) => {
        const key = `${data.brandId}|${data.idempotencyKey}`;
        if (stored.has(key))
          throw new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' });
        stored.set(key, { id: key, response: null });
        return Promise.resolve({ id: key });
      }),
      findUnique: vi.fn(({ where }) => {
        const { brandId, idempotencyKey } = where.brandId_idempotencyKey;
        return Promise.resolve(stored.get(`${brandId}|${idempotencyKey}`) ?? null);
      }),
      update: vi.fn(({ where, data }) => {
        stored.get(where.id)!.response = data.response;
        return Promise.resolve();
      }),
      delete: vi.fn(({ where }) => {
        stored.delete(where.id);
        return Promise.resolve();
      }),
    },
  };
  const ledger = {
    lockAccounts: vi.fn((ids: string[]) =>
      Promise.resolve(
        new Map(
          ids.flatMap((id) =>
            accounts.has(id) ? [[id, accounts.get(id)]] : [],
          ),
        ),
      ),
    ),
  };
  const handler = { type: LoyaltyAccountType.CERTIFICATE, remind };
  const abonementHandler = { type: LoyaltyAccountType.ABONEMENT, remind };
  const service = new LoyaltyExpiryRemindersService(
    testDb(db),
    ledger as never,
    [handler, abonementHandler] as never,
  );

  beforeEach(() => {
    stored.clear();
    clients.clear();
    accounts.clear();
    vi.clearAllMocks();
    remind.mockResolvedValue(true);
  });

  it('reminds clients with a phone and marks the accounts', async () => {
    accounts.set('a', account('a'));
    clients.set('client-a', { phone: '+375291112233' });
    const response = await service.request(BRAND, 'key-1', ['a'], ACTOR);
    expect(response).toEqual({ done: ['a'], skipped: [] });
    expect(remind).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({
      where: { id: 'a' },
      data: { expiryReminderSentAt: expect.any(Date) },
    });
  });

  it('sends nothing on a repeat with the same key and returns the first answer', async () => {
    accounts.set('a', account('a'));
    clients.set('client-a', { phone: '+375291112233' });
    const first = await service.request(BRAND, 'key-1', ['a'], ACTOR);
    const second = await service.request(BRAND, 'key-1', ['a'], ACTOR);
    expect(second).toEqual(first);
    expect(remind).toHaveBeenCalledTimes(1);
  });

  it('sends again with a new key', async () => {
    accounts.set('a', account('a'));
    clients.set('client-a', { phone: '+375291112233' });
    await service.request(BRAND, 'key-1', ['a'], ACTOR);
    await service.request(BRAND, 'key-2', ['a'], ACTOR);
    expect(remind).toHaveBeenCalledTimes(2);
  });

  it('skips with a reason each account it cannot remind and goes on with the rest', async () => {
    accounts.set('ok', account('ok'));
    clients.set('client-ok', { phone: '+375291112233' });
    accounts.set('nophone', account('nophone'));
    clients.set('client-nophone', { phone: null });
    accounts.set('used', account('used', { status: LoyaltyAccountStatus.USED }));
    accounts.set('foreign', account('foreign', { brandId: 'another-brand' }));
    const response = await service.request(
      BRAND,
      'key-1',
      ['nophone', 'used', 'foreign', 'missing', 'ok'],
      ACTOR,
    );
    expect(response.done).toEqual(['ok']);
    expect(response.skipped).toEqual([
      { id: 'nophone', reason: 'LOYALTY_REMINDER_NO_PHONE' },
      { id: 'used', reason: 'LOYALTY_REMINDER_NOT_ACTIVE' },
      { id: 'foreign', reason: 'LOYALTY_REMINDER_NOT_ACTIVE' },
      { id: 'missing', reason: 'LOYALTY_REMINDER_NOT_ACTIVE' },
    ]);
  });

  it('skips an account the handler has nothing to tell about', async () => {
    accounts.set('empty', account('empty'));
    clients.set('client-empty', { phone: '+375291112233' });
    remind.mockResolvedValue(false);
    const response = await service.request(BRAND, 'key-1', ['empty'], ACTOR);
    expect(response.skipped).toEqual([{ id: 'empty', reason: 'LOYALTY_REMINDER_NOT_ACTIVE' }]);
    expect(update).not.toHaveBeenCalled();
  });

  it('keeps going when one account fails', async () => {
    accounts.set('bad', account('bad'));
    accounts.set('ok', account('ok'));
    clients.set('client-bad', { phone: '+375291112233' });
    clients.set('client-ok', { phone: '+375291112233' });
    remind.mockRejectedValueOnce(new Error('boom')).mockResolvedValue(true);
    const response = await service.request(BRAND, 'key-1', ['bad', 'ok'], ACTOR);
    expect(response.done).toEqual(['ok']);
    expect(response.skipped).toEqual([{ id: 'bad', reason: 'LOYALTY_REMINDER_FAILED' }]);
  });

  it('answers 409 while the first request with the key is still running', async () => {
    stored.set(`${BRAND}|key-1`, { id: `${BRAND}|key-1`, response: null });
    await expect(service.request(BRAND, 'key-1', ['a'], ACTOR)).rejects.toMatchObject({
      status: 409,
    });
  });
});
