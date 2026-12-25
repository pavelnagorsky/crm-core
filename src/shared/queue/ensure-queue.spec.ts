import { ensureQueue } from './ensure-queue.js';

describe('ensureQueue', () => {
  it('sets the policy on creation only: pg-boss refuses to change it', async () => {
    const boss = { createQueue: vi.fn(), updateQueue: vi.fn() };
    await ensureQueue(boss as never, 'cards', {
      policy: 'singleton',
      retryLimit: 3,
    });
    expect(boss.createQueue).toHaveBeenCalledWith('cards', {
      policy: 'singleton',
      retryLimit: 3,
    });
    expect(boss.updateQueue).toHaveBeenCalledWith('cards', { retryLimit: 3 });
  });
});
