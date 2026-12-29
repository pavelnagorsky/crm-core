import { Logger } from '@nestjs/common';
import { SubscriptionNoticeKind } from '@prisma/client';
import { SubscriptionNoticesCron } from './subscription-notices.cron.js';

describe('SubscriptionNoticesCron', () => {
  const DAY_MS = 86_400_000;
  // 01.12.2026 00:00 in Minsk.
  const accessEndsAt = new Date('2026-11-30T21:00:00Z');
  // 28.11.2026 11:00 in Minsk: three days before, after 10:00 local.
  const now = new Date('2026-11-28T08:00:00Z');

  const billingSettings = {
    graceDays: 3,
    pendingRequestGraceDays: 3,
    reminderDaysBefore: [7, 3, 1],
    enforcementEnabled: true,
  };
  const subscription = (
    id: string,
    overrides: Record<string, unknown> = {},
  ) => ({
    id,
    brandId: `brand-${id}`,
    timezone: 'Europe/Minsk',
    trialEndsAt: accessEndsAt,
    paidUntil: null,
    accessEndsAt,
    graceExtendedUntil: null,
    suspendedAt: null,
    plan: null,
    ...overrides,
  });

  const settings = { get: vi.fn() };
  const notices = {
    findCandidates: vi.fn(),
    record: vi.fn(),
  };
  const renewals = { findExpected: vi.fn() };
  const cron = new SubscriptionNoticesCron(
    settings as never,
    notices as never,
    renewals as never,
  );

  /** Notice keys already in the "database". */
  let recorded: Set<string>;

  beforeEach(() => {
    vi.clearAllMocks();
    recorded = new Set();
    settings.get.mockResolvedValue(billingSettings);
    renewals.findExpected.mockResolvedValue(new Set());
    notices.findCandidates.mockResolvedValue([subscription('s1')]);
    notices.record.mockImplementation(
      async ({ id }: { id: string }, due: { kind: string; anchorAt: Date }) => {
        const key = `${id}:${due.kind}:${due.anchorAt.toISOString()}`;
        if (recorded.has(key)) return false;
        recorded.add(key);
        return true;
      },
    );
  });

  it('looks for candidates in the grace and reminder window', async () => {
    await cron.sendNotices(now);
    expect(notices.findCandidates).toHaveBeenCalledWith(
      new Date(now.getTime() - 7 * DAY_MS),
      new Date(now.getTime() + 8 * DAY_MS),
    );
  });

  it('records the nearest due notice', async () => {
    await expect(cron.sendNotices(now)).resolves.toBe(1);

    expect(notices.record).toHaveBeenCalledWith(
      expect.objectContaining({ id: 's1', brandId: 'brand-s1' }),
      {
        kind: SubscriptionNoticeKind.TRIAL_ENDING,
        anchorAt: accessEndsAt,
        daysBefore: 3,
      },
    );
  });

  it('a repeated run does not record the same notice again', async () => {
    await expect(cron.sendNotices(now)).resolves.toBe(1);
    await expect(
      cron.sendNotices(new Date(now.getTime() + 15 * 60_000)),
    ).resolves.toBe(0);
  });

  it('skips subscriptions with nothing due', async () => {
    notices.findCandidates.mockResolvedValue([
      // Seven days before is still ahead.
      subscription('far', { accessEndsAt: new Date('2026-12-30T21:00:00Z') }),
      subscription('suspended', {
        suspendedAt: new Date('2026-11-20T00:00:00Z'),
      }),
    ]);

    await expect(cron.sendNotices(now)).resolves.toBe(0);
    expect(notices.record).not.toHaveBeenCalled();
  });

  it('says nothing when the card will be charged by itself, except that the access is closed', async () => {
    renewals.findExpected.mockResolvedValue(new Set(['brand-s1']));
    await expect(cron.sendNotices(now)).resolves.toBe(0);
    // 04.12.2026 11:00 in Minsk: the grace days are over.
    const closed = new Date('2026-12-04T08:00:00Z');
    await expect(cron.sendNotices(closed)).resolves.toBe(1);
    expect(notices.record.mock.calls[0][1]).toMatchObject({
      kind: SubscriptionNoticeKind.ACCESS_LIMITED,
    });
  });

  it('a failed record does not stop the others and is not counted', async () => {
    notices.findCandidates.mockResolvedValue([
      subscription('s1'),
      subscription('s2'),
    ]);
    const logged = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    notices.record.mockRejectedValueOnce(new Error('db down'));

    await expect(cron.sendNotices(now)).resolves.toBe(1);
    expect(notices.record).toHaveBeenCalledTimes(2);
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
  });
});
