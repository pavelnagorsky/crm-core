import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { ExpiringAccountRow } from '../interfaces/expiring-account-row.interface.js';
import { expiryRemindSummary } from './expiry-remind-summary.rules.js';

const NOW = new Date('2026-12-09T12:00:00Z');
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);

const row = (id: string, over: Partial<ExpiringAccountRow> = {}): ExpiringAccountRow => ({
  accountId: id,
  type: 'CERTIFICATE',
  clientId: `c-${id}`,
  clientName: `Клиент ${id}`,
  clientPhone: '+375291112233',
  title: 'ABC',
  visitsLeft: null,
  balance: new Prisma.Decimal(50),
  validUntil: '2026-12-20',
  remindedAt: null,
  hasPhone: true,
  ...over,
});

describe('expiryRemindSummary', () => {
  it('takes the clients with a phone and counts the rest', () => {
    const summary = expiryRemindSummary(
      [row('a'), row('b', { hasPhone: false, clientPhone: null }), row('c', { clientId: null, hasPhone: false })],
      NOW,
    );
    expect(summary.accountIds).toEqual(['a']);
    expect(summary.noPhone).toBe(2);
  });

  it('names those reminded within the last day, not older ones', () => {
    const summary = expiryRemindSummary(
      [row('a', { remindedAt: hoursAgo(3) }), row('b', { remindedAt: hoursAgo(30) }), row('c')],
      NOW,
    );
    expect(summary.accountIds).toEqual(['a', 'b', 'c']);
    expect(summary.recentlyReminded).toEqual([
      { accountId: 'a', clientName: 'Клиент a', remindedAt: hoursAgo(3) },
    ]);
  });

  it('stops at 200 accounts', () => {
    const rows = Array.from({ length: 230 }, (_, i) => row(`id-${i}`));
    expect(expiryRemindSummary(rows, NOW).accountIds).toHaveLength(200);
  });
});
