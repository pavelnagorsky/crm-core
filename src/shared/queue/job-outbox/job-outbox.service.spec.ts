import { JOB_OUTBOX_KIND } from './constants/job-outbox.constants.js';
import { JobOutboxService } from './job-outbox.service.js';

class Marked {}
Reflect.defineMetadata(JOB_OUTBOX_KIND, true, Marked);

const kind = (overrides: Record<string, unknown> = {}) =>
  Object.assign(new Marked(), {
    name: 'things',
    orphanAfterMs: 60_000,
    batchSize: 10,
    needsQueue: true,
    findOrphans: vi.fn().mockResolvedValue([]),
    handOver: vi.fn().mockResolvedValue(true),
    purge: vi.fn().mockResolvedValue(0),
    ...overrides,
  });

const jobQueue = { ready: true };

function serviceOf(kinds: object[]): JobOutboxService {
  const discovery = {
    getProviders: () => [
      { instance: {} },
      { instance: undefined },
      ...kinds.map((instance) => ({ instance })),
    ],
  };
  const service = new JobOutboxService(discovery as never, jobQueue as never);
  service.onApplicationBootstrap();
  return service;
}

beforeEach(() => {
  jobQueue.ready = true;
});

describe('JobOutboxService.handOverOrphans', () => {
  it('hands over the orphans of every kind older than its window', async () => {
    const a = kind({ findOrphans: vi.fn().mockResolvedValue([{ id: '1' }]) });
    const b = kind({ name: 'other', orphanAfterMs: 5_000, batchSize: 3 });
    await serviceOf([a, b]).handOverOrphans();
    expect(a.handOver).toHaveBeenCalledExactlyOnceWith({ id: '1' });
    const [before, take] = b.findOrphans.mock.calls[0];
    expect(Date.now() - (before as Date).getTime()).toBeGreaterThanOrEqual(
      5_000,
    );
    expect(take).toBe(3);
  });

  it('goes on after a failing row and a failing kind', async () => {
    const a = kind({
      findOrphans: vi.fn().mockResolvedValue([{ id: '1' }, { id: '2' }]),
      handOver: vi
        .fn()
        .mockRejectedValueOnce(new Error('boom'))
        .mockResolvedValueOnce(true),
    });
    const broken = kind({
      findOrphans: vi.fn().mockRejectedValue(new Error('x')),
    });
    const c = kind({ findOrphans: vi.fn().mockResolvedValue([{ id: '3' }]) });
    await serviceOf([broken, a, c]).handOverOrphans();
    expect(a.handOver).toHaveBeenCalledTimes(2);
    expect(c.handOver).toHaveBeenCalledTimes(1);
  });

  it('skips kinds that need the queue while it is down, not the others', async () => {
    jobQueue.ready = false;
    const queued = kind();
    const direct = kind({ name: 'direct', needsQueue: false });
    await serviceOf([queued, direct]).handOverOrphans();
    expect(queued.findOrphans).not.toHaveBeenCalled();
    expect(direct.findOrphans).toHaveBeenCalled();
  });
});

describe('JobOutboxService.purgeOld', () => {
  it('purges every kind even if one fails', async () => {
    const broken = kind({ purge: vi.fn().mockRejectedValue(new Error('x')) });
    const ok = kind({ purge: vi.fn().mockResolvedValue(4) });
    await serviceOf([broken, ok]).purgeOld();
    expect(ok.purge).toHaveBeenCalledTimes(1);
  });
});
