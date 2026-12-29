import { SmsConnectionStatus, SmsMessageStatus } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { SmsBalanceLow } from '../events/sms-connection.events.js';
import { SmsConnectionService } from './sms-connection.service.js';

const NOW = new Date('2026-12-04T09:00:00Z');

describe('SmsConnectionService balance', () => {
  const updateMany = vi.fn();
  const tx = { smsConnection: { updateMany } };
  const db = {
    smsConnection: { findMany: vi.fn(), updateMany },
    smsMessage: { groupBy: vi.fn() },
    smsBalanceSnapshot: {
      upsert: vi.fn(),
      findMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    $transaction: vi.fn(async (run: (client: typeof tx) => unknown) => run(tx)),
  };
  const publisher = { publish: vi.fn().mockResolvedValue('event-1') };
  const service = new SmsConnectionService(
    testDb(db),
    {} as never,
    publisher as never,
  );
  const data = { smsLeft: 210, moneyLeft: null, daysLeft: 5 };

  beforeEach(() => vi.clearAllMocks());

  it('lists active connections of active locations', async () => {
    db.smsConnection.findMany.mockResolvedValue([]);
    await service.listActive();
    expect(db.smsConnection.findMany).toHaveBeenCalledWith({
      where: {
        status: SmsConnectionStatus.ACTIVE,
        location: { deletedAt: null, brand: { deletedAt: null } },
      },
    });
  });

  it('sums the parts of messages the services took', async () => {
    db.smsMessage.groupBy.mockResolvedValue([
      { locationId: 'loc-1', _sum: { segments: 42 } },
    ]);
    const since = new Date('2026-11-04T09:00:00Z');
    await expect(service.sentSegments(['loc-1'], since)).resolves.toEqual(
      new Map([['loc-1', 42]]),
    );
    expect(db.smsMessage.groupBy).toHaveBeenCalledWith({
      by: ['locationId'],
      where: {
        locationId: { in: ['loc-1'] },
        sentAt: { gte: since },
        status: {
          in: [
            SmsMessageStatus.SENT,
            SmsMessageStatus.DELIVERED,
            SmsMessageStatus.NOT_DELIVERED,
            SmsMessageStatus.UNKNOWN,
          ],
        },
      },
      _sum: { segments: true },
    });
  });

  it('sets the mark and publishes in one transaction, once', async () => {
    updateMany.mockResolvedValueOnce({ count: 1 });
    updateMany.mockResolvedValueOnce({ count: 0 });
    const connection = { id: 'connection-1', locationId: 'loc-1' };

    await expect(service.balanceLow(connection, data, NOW)).resolves.toBe(true);
    await expect(service.balanceLow(connection, data, NOW)).resolves.toBe(
      false,
    );

    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'connection-1', lowBalanceNotifiedAt: null },
      data: { lowBalanceNotifiedAt: NOW },
    });
    expect(publisher.publish).toHaveBeenCalledTimes(1);
    expect(publisher.publish).toHaveBeenCalledWith(SmsBalanceLow, {
      locationId: 'loc-1',
      actor: SYSTEM_ACTOR,
      data,
      occurredAt: NOW,
    });
  });

  it('stores the balance of the UTC day, the same day replaces it', async () => {
    await service.saveSnapshot('connection-1', '152.5', NOW);
    expect(db.smsBalanceSnapshot.upsert).toHaveBeenCalledWith({
      where: {
        connectionId_day: {
          connectionId: 'connection-1',
          day: new Date('2026-12-04T00:00:00Z'),
        },
      },
      create: {
        connectionId: 'connection-1',
        day: new Date('2026-12-04T00:00:00Z'),
        credits: '152.5',
      },
      update: { credits: '152.5' },
    });
  });

  it('reads the snapshots of the last 30 days as numbers', async () => {
    db.smsBalanceSnapshot.findMany.mockResolvedValue([
      { day: new Date('2026-12-03T00:00:00Z'), credits: '12.5000' },
    ]);
    await expect(service.snapshotsOf('connection-1', NOW)).resolves.toEqual([
      { day: new Date('2026-12-03T00:00:00Z'), credits: 12.5 },
    ]);
    expect(db.smsBalanceSnapshot.findMany).toHaveBeenCalledWith({
      where: {
        connectionId: 'connection-1',
        day: { gte: new Date('2026-11-04T00:00:00Z') },
      },
      orderBy: { day: 'asc' },
    });
  });

  it('purges snapshots older than 45 days', async () => {
    await service.purgeSnapshots(NOW);
    expect(db.smsBalanceSnapshot.deleteMany).toHaveBeenCalledWith({
      where: { day: { lt: new Date('2026-10-20T00:00:00Z') } },
    });
  });

  it('clears the mark when the balance is enough again', async () => {
    updateMany.mockResolvedValue({ count: 1 });
    await service.balanceRestored('connection-1');
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'connection-1', lowBalanceNotifiedAt: { not: null } },
      data: { lowBalanceNotifiedAt: null },
    });
  });
});
