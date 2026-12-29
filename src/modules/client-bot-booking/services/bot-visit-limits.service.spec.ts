import { beforeEach, describe, expect, it, vi } from 'vitest';
import { inTransaction } from '../../../shared/database/transactions/testing/test-database.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { BotVisitLimits } from './bot-visit-limits.service.js';

describe('BotVisitLimits', () => {
  const visits = { botVisits: vi.fn() };
  const limits = new BotVisitLimits(visits as never);
  const who = { brandId: 'brand', clientId: 'client', phone: '375291234567' };
  const lock = vi.spyOn(AdvisoryLock, 'xact').mockResolvedValue(undefined);

  beforeEach(() => {
    lock.mockClear();
    visits.botVisits.mockResolvedValue({
      lastDay: 0,
      upcoming: 0,
      upcomingSessions: 0,
    });
  });

  it('locks the phone, then the card: two phones of one card wait for each other', async () => {
    await inTransaction({}, () => limits.admit(who, false));
    expect(lock.mock.calls.map((key) => key)).toEqual([
      ['client-bot-booking', 'brand', '375291234567'],
      ['client-bot-booking', 'client'],
    ]);
  });

  it.each([
    ['UPCOMING', { upcoming: 5 }, false],
    ['DAY', { lastDay: 3 }, false],
    ['SESSIONS', { upcomingSessions: 12 }, true],
  ])('refuses over %s', async (limit, counts, isSession) => {
    visits.botVisits.mockResolvedValue({
      lastDay: 0,
      upcoming: 0,
      upcomingSessions: 0,
      ...counts,
    });
    await expect(
      inTransaction({}, () => limits.admit(who, isSession)),
    ).rejects.toMatchObject({ payload: { limit } });
  });
});
