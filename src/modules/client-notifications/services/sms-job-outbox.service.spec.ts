import { SmsJobOutbox } from './sms-job-outbox.service.js';

const tx = {};
const messages = {
  findOrphans: vi.fn(),
  assignJob: vi.fn(),
  deleteCreatedBefore: vi.fn(),
  transaction: vi.fn(async (run: (t: object) => unknown) => run(tx)),
};
const queue = { send: vi.fn() };
const outbox = new SmsJobOutbox(messages as never, queue as never);

beforeEach(() => vi.clearAllMocks());

describe('SmsJobOutbox', () => {
  it('needs the queue', () => {
    expect(outbox.needsQueue).toBe(true);
  });

  it('queues a waiting SMS at its send time, once', async () => {
    const sendAt = new Date('2026-01-01T10:00:00Z');
    messages.assignJob.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await outbox.handOver({ id: 's1', sendAt } as never)).toBe(true);
    expect(await outbox.handOver({ id: 's2', sendAt } as never)).toBe(false);
    expect(queue.send).toHaveBeenCalledExactlyOnceWith(
      [{ messageId: 's1', jobId: expect.any(String), sendAt }],
      tx,
    );
  });

  it('removes SMS older than 12 months', async () => {
    messages.deleteCreatedBefore.mockResolvedValue(3);
    expect(await outbox.purge()).toBe(3);
    expect(messages.deleteCreatedBefore).toHaveBeenCalledWith(expect.any(Date));
  });
});
