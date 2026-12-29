import { inTransaction } from '../../../../shared/database/transactions/testing/test-database.js';
import { StaffDayLock } from './staff-day-lock.service.js';

describe('StaffDayLock', () => {
  const lock = new StaffDayLock();
  const at = (staffId: string, startAt: string, endAt: string) => ({
    staffId,
    startAt: new Date(startAt),
    endAt: new Date(endAt),
  });
  const keysOf = async (
    items: ReturnType<typeof at>[],
    timezone = 'UTC',
  ): Promise<string[]> => {
    const tx = { $executeRaw: vi.fn() };
    await inTransaction(tx, () => lock.lock(items, timezone));
    return tx.$executeRaw.mock.calls.map((call) => call[1] as string);
  };

  it('locks each staff member and day once, in one order whatever the order of items', async () => {
    const items = ['staff-1', 'staff-2', 'staff-1'].map((staffId) =>
      at(staffId, '2026-10-17T10:00:00Z', '2026-10-17T11:00:00Z'),
    );
    const keys = await keysOf(items);
    expect(keys).toHaveLength(2);
    expect(keys[0] < keys[1]).toBe(true);
    expect(await keysOf([...items].reverse())).toEqual(keys);
  });

  it('locks both local days of an item that crosses midnight', async () => {
    expect(
      await keysOf([
        at('staff-1', '2026-10-17T20:30:00Z', '2026-10-17T21:30:00Z'),
      ], 'Europe/Minsk'),
    ).toHaveLength(2);
  });

  it('locks one day when an item ends at midnight', async () => {
    expect(
      await keysOf([
        at('staff-1', '2026-10-17T20:00:00Z', '2026-10-17T21:00:00Z'),
      ], 'Europe/Minsk'),
    ).toHaveLength(1);
  });
});
