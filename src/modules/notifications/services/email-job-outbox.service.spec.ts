import { EmailJobOutbox } from './email-job-outbox.service.js';

const tx = {};
const db = {
  $transaction: vi.fn(async (run: (t: object) => unknown) => run(tx)),
};
const log = {
  findOrphans: vi.fn(),
  assignJob: vi.fn(),
  deleteQueuedBefore: vi.fn(),
};
const queue = { send: vi.fn() };
const outbox = new EmailJobOutbox(db as never, log as never, queue as never);

beforeEach(() => vi.clearAllMocks());

describe('EmailJobOutbox', () => {
  it('needs the queue', () => {
    expect(outbox.needsQueue).toBe(true);
  });

  it('queues a waiting email in a transaction, once', async () => {
    log.assignJob.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await outbox.handOver({ id: 'm1' } as never)).toBe(true);
    expect(await outbox.handOver({ id: 'm2' } as never)).toBe(false);
    expect(queue.send).toHaveBeenCalledExactlyOnceWith(
      [{ messageId: 'm1', jobId: expect.any(String) }],
      tx,
    );
  });

  it('removes queued emails past the retention', async () => {
    log.deleteQueuedBefore.mockResolvedValue(2);
    expect(await outbox.purge()).toBe(2);
    expect(log.deleteQueuedBefore).toHaveBeenCalledWith(expect.any(Date));
  });
});
