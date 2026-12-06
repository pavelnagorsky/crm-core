import { BookingSlotLockService } from './booking-slot-lock.service.js';

describe('BookingSlotLockService', () => {
  const startAt = new Date('2026-10-17T10:00:00Z');
  const endAt = new Date('2026-10-17T11:00:00Z');
  const items = ['staff-1', 'staff-2', 'staff-1'].map((staffId) => ({
    staffId,
    startAt,
    endAt,
  }));

  it('rejects overlapping items assigned to the same staff before querying the calendar', async () => {
    const calendar = { findUnavailableSlot: vi.fn() };
    const service = new BookingSlotLockService(calendar as never);
    await expect(
      service.assertSlotsAvailable(
        'location',
        [items[0], items[0]],
        'UTC',
        {} as never,
      ),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_SLOT_UNAVAILABLE' });
    expect(calendar.findUnavailableSlot).not.toHaveBeenCalled();
  });

  it('passes the moved items with their ids, so the visit does not block itself', async () => {
    const calendar = { findUnavailableSlot: vi.fn().mockResolvedValue(null) };
    const service = new BookingSlotLockService(calendar as never);
    const tx = {} as never;
    const moved = items
      .slice(0, 2)
      .map((item, index) => ({ ...item, id: `item-${index}` }));
    await service.assertSlotsAvailable('location', moved, 'UTC', tx);
    expect(calendar.findUnavailableSlot).toHaveBeenCalledWith(
      'location',
      moved,
      'UTC',
      tx,
    );
  });

  it('locks each staff/day once in a stable order regardless of item order', async () => {
    const service = new BookingSlotLockService({} as never);
    const firstTx = { $executeRaw: vi.fn() };
    const secondTx = { $executeRaw: vi.fn() };
    await service.lockSlots(items, 'UTC', firstTx as never);
    await service.lockSlots([...items].reverse(), 'UTC', secondTx as never);
    const keys = firstTx.$executeRaw.mock.calls.map((call) => call[1]);
    expect(keys).toHaveLength(2);
    expect(keys[0] < keys[1]).toBe(true);
    expect(keys).toEqual(
      secondTx.$executeRaw.mock.calls.map((call) => call[1]),
    );
  });

  it('refuses a slot the re-check in the open transaction finds taken', async () => {
    const calendar = {
      findUnavailableSlot: vi.fn().mockResolvedValue(items[0]),
    };
    const service = new BookingSlotLockService(calendar as never);
    await expect(
      service.assertSlotsAvailable(
        'location-1',
        [items[0]],
        'UTC',
        {} as never,
      ),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_SLOT_UNAVAILABLE' });
  });
});
