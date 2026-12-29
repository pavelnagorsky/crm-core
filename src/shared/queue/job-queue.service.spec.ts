import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ambientClient } from '../database/transactions/ambient-client.js';
import { JobQueueService } from './job-queue.service.js';

function queueWith(
  deadJobs: Record<
    string,
    { id: string; data: object; singletonKey?: string | null }[]
  >,
) {
  const service = new JobQueueService(
    new ConfigService({ database: { url: 'postgresql://x:x@127.0.0.1:1/x' } }),
  );
  const boss = {
    findJobs: vi.fn(async (name: string) => deadJobs[name] ?? []),
    send: vi.fn().mockResolvedValue('new'),
    deleteJob: vi.fn(),
  };
  Object.assign(service, { boss, isReady: true });
  return { service, boss };
}

describe('JobQueueService.replayDeadLetters', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('puts every given-up job back into its queue with the same data and empties the dead letters', async () => {
    const { service, boss } = queueWith({
      'deliver-failed': [
        { id: 'j1', data: { notificationId: 'n1' } },
        { id: 'j2', data: { notificationId: 'n2' } },
      ],
    });
    service.watchDeadLetter('deliver', 'deliver-failed');

    await expect(service.replayDeadLetters()).resolves.toBe(2);

    expect(boss.send.mock.calls).toEqual([
      ['deliver', { notificationId: 'n1' }],
      ['deliver', { notificationId: 'n2' }],
    ]);
    expect(boss.deleteJob.mock.calls).toEqual([
      ['deliver-failed', 'j1'],
      ['deliver-failed', 'j2'],
    ]);
  });

  it('keeps the singleton key: a replayed job never runs beside another one of its key', async () => {
    const { service, boss } = queueWith({
      'deliver-failed': [
        { id: 'j1', data: { cardId: 'c1' }, singletonKey: 'c1' },
        { id: 'j2', data: { cardId: 'c2' }, singletonKey: null },
      ],
    });
    service.watchDeadLetter('deliver', 'deliver-failed');

    await expect(service.replayDeadLetters()).resolves.toBe(2);

    expect(boss.send.mock.calls).toEqual([
      ['deliver', { cardId: 'c1' }, { singletonKey: 'c1' }],
      ['deliver', { cardId: 'c2' }],
    ]);
  });

  it('keeps a dead letter whose job could not be sent again', async () => {
    const { service, boss } = queueWith({
      'deliver-failed': [{ id: 'j1', data: { notificationId: 'n1' } }],
    });
    boss.send.mockRejectedValue(new Error('down'));
    service.watchDeadLetter('deliver', 'deliver-failed');

    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await expect(service.replayDeadLetters()).resolves.toBe(0);
    expect(boss.deleteJob).not.toHaveBeenCalled();
  });

  it('does nothing while the queue is down or nothing is watched', async () => {
    const { service, boss } = queueWith({});
    await expect(service.replayDeadLetters()).resolves.toBe(0);
    Object.assign(service, { isReady: false });
    service.watchDeadLetter('deliver', 'deliver-failed');
    await expect(service.replayDeadLetters()).resolves.toBe(0);
    expect(boss.findJobs).not.toHaveBeenCalled();
  });
});

describe('JobQueueService.insert', () => {
  const setup = () => {
    const { service } = queueWith({});
    const insert = vi.fn();
    Object.assign(service, { boss: { insert } });
    return { service, insert };
  };

  it('writes the jobs in the open transaction', async () => {
    const { service, insert } = setup();
    const tx = { $queryRawUnsafe: vi.fn().mockResolvedValue([]) };
    const db = ambientClient({
      $transaction: (work: (client: object) => Promise<unknown>) => work(tx),
    });
    await db.$transaction(() => service.insert('q', [{ data: { id: 1 } }]));
    await insert.mock.calls[0][2].db.executeSql('SELECT 1', [1]);
    expect(tx.$queryRawUnsafe).toHaveBeenCalledWith('SELECT 1', 1);
  });

  it('writes them on its own outside of one', async () => {
    const { service, insert } = setup();
    await service.insert('q', [{ data: { id: 1 } }]);
    expect(insert).toHaveBeenCalledWith('q', [{ data: { id: 1 } }], undefined);
  });
});
