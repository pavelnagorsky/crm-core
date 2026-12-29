import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppRole } from '../../../shared/enums/app-role.enum.js';
import {
  TELEGRAM_CARD_DEAD_LETTER_QUEUE,
  TELEGRAM_CARD_QUEUE,
} from '../constants/telegram-card-queue.constants.js';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';
import { TelegramCardQueueService } from './telegram-card-queue.service.js';

function setup(role: AppRole = AppRole.WORKER, enabled = true) {
  const boss = {
    createQueue: vi.fn(),
    updateQueue: vi.fn(),
    work: vi.fn(),
    send: vi.fn(),
    insert: vi.fn(),
  };
  const jobQueue = {
    boss,
    insert: JobQueueService.prototype.insert,
    watchDeadLetter: vi.fn(),
    onReady: (listener: (value: typeof boss) => Promise<void>) =>
      listener(boss),
  };
  const sender = { process: vi.fn().mockResolvedValue(null) };
  const service = new TelegramCardQueueService(
    jobQueue as never,
    sender as never,
    { enabled } as never,
    new ConfigService({ app: { role } }),
  );
  return { service, boss, jobQueue, sender };
}

const job = (retryCount = 0) => ({
  id: 'job-1',
  data: { cardId: 'card-1' },
  retryCount,
  retryLimit: 5,
});

describe('TelegramCardQueueService', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('creates a singleton queue with dead letters; only a worker works it', async () => {
    const worker = setup();
    await worker.service.onApplicationBootstrap();
    expect(worker.boss.createQueue).toHaveBeenLastCalledWith(
      TELEGRAM_CARD_QUEUE,
      expect.objectContaining({
        policy: 'singleton',
        deadLetter: TELEGRAM_CARD_DEAD_LETTER_QUEUE,
      }),
    );
    expect(worker.boss.work).toHaveBeenCalledExactlyOnceWith(
      TELEGRAM_CARD_QUEUE,
      expect.objectContaining({ pollingIntervalSeconds: 0.5 }),
      expect.any(Function),
    );
    expect(worker.jobQueue.watchDeadLetter).toHaveBeenCalledExactlyOnceWith(
      TELEGRAM_CARD_QUEUE,
      TELEGRAM_CARD_DEAD_LETTER_QUEUE,
    );

    const api = setup(AppRole.API);
    await api.service.onApplicationBootstrap();
    expect(api.boss.createQueue).toHaveBeenCalledTimes(2);
    expect(api.boss.work).not.toHaveBeenCalled();
    expect(api.jobQueue.watchDeadLetter).not.toHaveBeenCalled();
  });

  it('has no queue while the feature is off', async () => {
    const { service, boss, jobQueue } = setup(AppRole.ALL, false);
    await service.onApplicationBootstrap();
    expect(boss.createQueue).not.toHaveBeenCalled();
    expect(jobQueue.watchDeadLetter).not.toHaveBeenCalled();
  });

  it('keys every job by its card, or by the chat of the news', async () => {
    const { service, boss } = setup();
    const startAfter = new Date('2026-12-24T17:00:00Z');
    const replaced = { chatId: 100, account: '@o', url: 'u', until: 'x' };
    await service.send([
      { data: { cardId: 'card-1' }, startAfter },
      { data: { replaced } },
    ]);
    expect(boss.insert.mock.calls[0].slice(0, 2)).toEqual([
      TELEGRAM_CARD_QUEUE,
      [
        { data: { cardId: 'card-1' }, singletonKey: 'card-1', startAfter },
        { data: { replaced }, singletonKey: 'replaced:100' },
      ],
    ]);
    await service.send([]);
    expect(boss.insert).toHaveBeenCalledOnce();
  });

  it('puts a job off under the same key', async () => {
    const { service, boss, sender } = setup();
    await service.work(job());
    expect(boss.send).not.toHaveBeenCalled();
    sender.process.mockResolvedValue(30);
    await service.work(job());
    expect(boss.send).toHaveBeenCalledExactlyOnceWith(
      TELEGRAM_CARD_QUEUE,
      { cardId: 'card-1' },
      { singletonKey: 'card-1', startAfter: 30 },
    );
  });

  it('logs a job lost on the last failed attempt', async () => {
    const error = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const { service, sender } = setup();
    sender.process.mockRejectedValue(new Error('bot down'));
    await expect(service.work(job(4))).rejects.toThrow('bot down');
    expect(error).not.toHaveBeenCalled();
    await expect(service.work(job(5))).rejects.toThrow('bot down');
    expect(error).toHaveBeenCalledExactlyOnceWith(
      'job lost: queue=telegram-card jobId=job-1 cardId=card-1 error=bot down',
    );
  });
});
