import { StaffNotificationJobOutbox } from './staff-notification-job-outbox.service.js';

const rows = { findOverdue: vi.fn(), deleteCreatedBefore: vi.fn() };
const delivery = { process: vi.fn() };
const outbox = new StaffNotificationJobOutbox(rows as never, delivery as never);

beforeEach(() => vi.clearAllMocks());

describe('StaffNotificationJobOutbox', () => {
  it('delivers directly, so it does not need the queue', async () => {
    expect(outbox.needsQueue).toBe(false);
    expect(await outbox.handOver({ id: 'n1' } as never)).toBe(true);
    expect(delivery.process).toHaveBeenCalledWith('n1', expect.any(Date));
  });

  it('finds the overdue rows', async () => {
    const before = new Date();
    await outbox.findOrphans(before, 5);
    expect(rows.findOverdue).toHaveBeenCalledWith(before, 5);
  });

  it('removes notifications past the retention', async () => {
    rows.deleteCreatedBefore.mockResolvedValue(7);
    expect(await outbox.purge()).toBe(7);
  });
});
