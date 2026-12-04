import { SmsConnection } from '@prisma/client';
import { SmsBalanceCron } from './sms-balance.cron.js';

const NOW = new Date('2026-12-04T09:00:00Z');

function connection(
  locationId: string,
  overrides: Partial<SmsConnection> = {},
): SmsConnection {
  return {
    id: `connection-${locationId}`,
    locationId,
    lowBalanceNotifiedAt: null,
    ...overrides,
  } as SmsConnection;
}

describe('SmsBalanceCron', () => {
  const connections = {
    listActive: vi.fn(),
    sentSegments: vi.fn(),
    balanceOf: vi.fn(),
    balanceLow: vi.fn(),
    balanceRestored: vi.fn(),
    saveSnapshot: vi.fn(),
    snapshotsOf: vi.fn(),
    purgeSnapshots: vi.fn(),
  };
  const cron = new SmsBalanceCron(connections as never);

  beforeEach(() => {
    vi.clearAllMocks();
    connections.balanceLow.mockResolvedValue(true);
    connections.purgeSnapshots.mockResolvedValue(undefined);
  });

  it('reads the use of the last 30 days and notifies below 7 days', async () => {
    connections.listActive.mockResolvedValue([connection('loc-1')]);
    // 40 a day.
    connections.sentSegments.mockResolvedValue(new Map([['loc-1', 1200]]));
    connections.balanceOf.mockResolvedValue({
      sms: 210,
      money: null,
      credits: null,
    });

    await expect(cron.check(NOW)).resolves.toBe(1);

    expect(connections.sentSegments).toHaveBeenCalledWith(
      ['loc-1'],
      new Date('2026-11-04T09:00:00Z'),
    );
    expect(connections.balanceLow).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'connection-loc-1' }),
      { smsLeft: 210, moneyLeft: null, daysLeft: 5 },
      NOW,
    );
  });

  it('does not notify again while the mark is set', async () => {
    connections.listActive.mockResolvedValue([
      connection('loc-1', { lowBalanceNotifiedAt: new Date('2026-12-03') }),
    ]);
    connections.sentSegments.mockResolvedValue(new Map([['loc-1', 1200]]));
    connections.balanceOf.mockResolvedValue({
      sms: 10,
      money: null,
      credits: null,
    });

    await expect(cron.check(NOW)).resolves.toBe(0);
    expect(connections.balanceLow).not.toHaveBeenCalled();
    expect(connections.balanceRestored).not.toHaveBeenCalled();
  });

  it('clears the mark when the balance lasts 7 days again', async () => {
    connections.listActive.mockResolvedValue([
      connection('loc-1', { lowBalanceNotifiedAt: new Date('2026-12-01') }),
      connection('loc-2'),
    ]);
    connections.sentSegments.mockResolvedValue(
      new Map([
        ['loc-1', 1200],
        ['loc-2', 1200],
      ]),
    );
    connections.balanceOf.mockResolvedValue({
      sms: 280,
      money: null,
      credits: null,
    });

    await expect(cron.check(NOW)).resolves.toBe(0);
    expect(connections.balanceRestored).toHaveBeenCalledTimes(1);
    expect(connections.balanceRestored).toHaveBeenCalledWith(
      'connection-loc-1',
    );
    expect(connections.balanceLow).not.toHaveBeenCalled();
  });

  it('skips locations without sends and balances it cannot judge', async () => {
    connections.listActive.mockResolvedValue([
      connection('quiet'),
      connection('money-only'),
      connection('no-answer'),
    ]);
    connections.sentSegments.mockResolvedValue(
      new Map([
        ['money-only', 300],
        ['no-answer', 300],
      ]),
    );
    connections.balanceOf.mockImplementation(async (c: SmsConnection) =>
      c.locationId === 'money-only'
        ? { sms: null, money: '1.20', credits: null }
        : null,
    );

    await expect(cron.check(NOW)).resolves.toBe(0);
    expect(connections.balanceOf).toHaveBeenCalledTimes(3);
    expect(connections.balanceLow).not.toHaveBeenCalled();
    expect(connections.balanceRestored).not.toHaveBeenCalled();
  });

  describe('credits only (no message count)', () => {
    const points = (values: number[]) =>
      values.map((credits, i) => ({
        day: new Date(Date.UTC(2026, 10, 28 + i)),
        credits,
      }));
    const creditsOnly = (credits: string) => ({
      sms: null,
      money: null,
      credits,
    });

    it('saves the snapshot and forecasts by the drop of the snapshots', async () => {
      connections.listActive.mockResolvedValue([connection('loc-1')]);
      connections.sentSegments.mockResolvedValue(new Map());
      connections.balanceOf.mockResolvedValue(creditsOnly('40'));
      // 10 a day: 40 left last 4 days.
      connections.snapshotsOf.mockResolvedValue(
        points([100, 90, 80, 70, 60, 50, 40]),
      );

      await expect(cron.check(NOW)).resolves.toBe(1);

      expect(connections.saveSnapshot).toHaveBeenCalledWith(
        'connection-loc-1',
        '40',
        NOW,
      );
      expect(connections.snapshotsOf).toHaveBeenCalledWith(
        'connection-loc-1',
        NOW,
      );
      expect(connections.balanceLow).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'connection-loc-1' }),
        { smsLeft: null, moneyLeft: null, daysLeft: 4 },
        NOW,
      );
      expect(connections.purgeSnapshots).toHaveBeenCalledWith(NOW);
    });

    it('does not notify at exactly 7 days and clears the mark', async () => {
      connections.listActive.mockResolvedValue([
        connection('loc-1', { lowBalanceNotifiedAt: new Date('2026-12-01') }),
      ]);
      connections.sentSegments.mockResolvedValue(new Map());
      connections.balanceOf.mockResolvedValue(creditsOnly('70'));
      connections.snapshotsOf.mockResolvedValue(
        points([130, 120, 110, 100, 90, 80, 70]),
      );

      await expect(cron.check(NOW)).resolves.toBe(0);
      expect(connections.balanceLow).not.toHaveBeenCalled();
      expect(connections.balanceRestored).toHaveBeenCalledWith(
        'connection-loc-1',
      );
    });

    it('skips with fewer than 7 snapshots', async () => {
      connections.listActive.mockResolvedValue([connection('loc-1')]);
      connections.sentSegments.mockResolvedValue(new Map());
      connections.balanceOf.mockResolvedValue(creditsOnly('10'));
      connections.snapshotsOf.mockResolvedValue(
        points([100, 90, 80, 70, 60, 10]),
      );

      await expect(cron.check(NOW)).resolves.toBe(0);
      expect(connections.saveSnapshot).toHaveBeenCalled();
      expect(connections.balanceLow).not.toHaveBeenCalled();
    });

    it('a top-up in the history is not use', async () => {
      connections.listActive.mockResolvedValue([connection('loc-1')]);
      connections.sentSegments.mockResolvedValue(new Map());
      connections.balanceOf.mockResolvedValue(creditsOnly('490'));
      // Drops of 10 five times over 6 pairs: 8.33 a day, 490 lasts 58 days.
      connections.snapshotsOf.mockResolvedValue(
        points([100, 90, 80, 70, 60, 500, 490]),
      );

      await expect(cron.check(NOW)).resolves.toBe(0);
      expect(connections.balanceLow).not.toHaveBeenCalled();
    });

    it('does not use snapshots when the messages are counted', async () => {
      connections.listActive.mockResolvedValue([connection('loc-1')]);
      connections.sentSegments.mockResolvedValue(new Map([['loc-1', 1200]]));
      connections.balanceOf.mockResolvedValue({
        sms: 210,
        money: '5.00',
        credits: '5.00',
      });

      await expect(cron.check(NOW)).resolves.toBe(1);
      expect(connections.saveSnapshot).toHaveBeenCalledWith(
        'connection-loc-1',
        '5.00',
        NOW,
      );
      expect(connections.snapshotsOf).not.toHaveBeenCalled();
      expect(connections.balanceLow).toHaveBeenCalledWith(
        expect.anything(),
        { smsLeft: 210, moneyLeft: '5.00', daysLeft: 5 },
        NOW,
      );
    });

    it('a failed purge does not fail the check', async () => {
      connections.listActive.mockResolvedValue([connection('loc-1')]);
      connections.sentSegments.mockResolvedValue(new Map());
      connections.balanceOf.mockResolvedValue(null);
      connections.purgeSnapshots.mockRejectedValue(new Error('db down'));
      await expect(cron.check(NOW)).resolves.toBe(0);
    });
  });

  it('a failed check does not stop the others', async () => {
    connections.listActive.mockResolvedValue([
      connection('loc-1'),
      connection('loc-2'),
    ]);
    connections.sentSegments.mockResolvedValue(
      new Map([
        ['loc-1', 300],
        ['loc-2', 300],
      ]),
    );
    connections.balanceOf
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValueOnce({ sms: 1, money: null, credits: null });

    await expect(cron.check(NOW)).resolves.toBe(1);
  });

  it('does nothing without active connections', async () => {
    connections.listActive.mockResolvedValue([]);
    await expect(cron.check(NOW)).resolves.toBe(0);
    expect(connections.sentSegments).not.toHaveBeenCalled();
  });
});
