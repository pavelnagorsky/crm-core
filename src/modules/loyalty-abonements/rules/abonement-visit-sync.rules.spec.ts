import { BookingStatus, LoyaltyEntryKind, Prisma } from '@prisma/client';
import { AbonementSyncItem } from '../interfaces/abonement-sync-item.interface.js';
import { AbonementSyncLine } from '../interfaces/abonement-sync-line.interface.js';
import { planVisitSync, shouldWriteOff } from './abonement-visit-sync.rules.js';

const item = (overrides: Partial<AbonementSyncItem> = {}): AbonementSyncItem => ({
  id: 'i1',
  accountId: 'a1',
  counterId: 'c1',
  visitPrice: new Prisma.Decimal('45.00'),
  locationId: 'l1',
  startAt: new Date('2026-12-01T10:00:00Z'),
  noShowWritesOff: null,
  ...overrides,
});
const visit = (itemId = 'i1', accountId = 'a1'): AbonementSyncLine => ({
  bookingItemId: itemId,
  accountId,
  kind: LoyaltyEntryKind.VISIT,
});
const reversal = (itemId = 'i1', accountId = 'a1'): AbonementSyncLine => ({
  bookingItemId: itemId,
  accountId,
  kind: LoyaltyEntryKind.VISIT_REVERSAL,
});
const booking = (status: BookingStatus, deleted = false) => ({ status, deleted });

describe('shouldWriteOff', () => {
  it('writes off a completed visit and a no-show only with the decision', () => {
    expect(shouldWriteOff(booking(BookingStatus.COMPLETED), item())).toBe(true);
    expect(shouldWriteOff(booking(BookingStatus.NO_SHOW), item())).toBe(false);
    expect(shouldWriteOff(booking(BookingStatus.NO_SHOW), item({ noShowWritesOff: false }))).toBe(false);
    expect(shouldWriteOff(booking(BookingStatus.NO_SHOW), item({ noShowWritesOff: true }))).toBe(true);
  });

  it('writes nothing off a deleted booking or an item without an abonement', () => {
    expect(shouldWriteOff(booking(BookingStatus.COMPLETED, true), item())).toBe(false);
    expect(
      shouldWriteOff(booking(BookingStatus.COMPLETED), item({ accountId: null, counterId: null })),
    ).toBe(false);
    expect(shouldWriteOff(booking(BookingStatus.CONFIRMED), item())).toBe(false);
  });
});

describe('planVisitSync', () => {
  it('records a visit of a completed booking once: a repeat plans nothing', () => {
    const first = planVisitSync(booking(BookingStatus.COMPLETED), [item()], []);
    expect(first.record.map((row) => row.id)).toEqual(['i1']);
    expect(first.reverse).toEqual([]);
    const repeat = planVisitSync(booking(BookingStatus.COMPLETED), [item()], [visit()]);
    expect(repeat).toEqual({ reverse: [], record: [] });
  });

  it('reverses the visit when the booking leaves COMPLETED, and only once', () => {
    const plan = planVisitSync(booking(BookingStatus.CONFIRMED), [item()], [visit()]);
    expect(plan.reverse).toEqual([{ bookingItemId: 'i1', accountId: 'a1' }]);
    expect(plan.record).toEqual([]);
    expect(
      planVisitSync(booking(BookingStatus.CONFIRMED), [item()], [visit(), reversal()]),
    ).toEqual({ reverse: [], record: [] });
  });

  it('does not depend on the order of events: completed again after a reversal writes off again', () => {
    const lines = [visit(), reversal()];
    expect(planVisitSync(booking(BookingStatus.COMPLETED), [item()], lines).record).toHaveLength(1);
    // A late «cancelled» event after the booking is completed again changes nothing.
    expect(
      planVisitSync(booking(BookingStatus.COMPLETED), [item()], [...lines, visit()]),
    ).toEqual({ reverse: [], record: [] });
  });

  it('reverses visits of a deleted booking', () => {
    expect(
      planVisitSync(booking(BookingStatus.COMPLETED, true), [item()], [visit()]).reverse,
    ).toEqual([{ bookingItemId: 'i1', accountId: 'a1' }]);
  });

  it('writes off a no-show by its decision and gives it back when the decision goes', () => {
    expect(
      planVisitSync(booking(BookingStatus.NO_SHOW), [item({ noShowWritesOff: true })], []).record,
    ).toHaveLength(1);
    expect(
      planVisitSync(booking(BookingStatus.NO_SHOW), [item({ noShowWritesOff: false })], []).record,
    ).toHaveLength(0);
    expect(
      planVisitSync(booking(BookingStatus.CONFIRMED), [item()], [visit()]).reverse,
    ).toHaveLength(1);
  });

  it('moves a visit to the abonement the item is on now', () => {
    const plan = planVisitSync(
      booking(BookingStatus.COMPLETED),
      [item({ accountId: 'a2', counterId: 'c2' })],
      [visit('i1', 'a1')],
    );
    expect(plan.reverse).toEqual([{ bookingItemId: 'i1', accountId: 'a1' }]);
    expect(plan.record.map((row) => row.accountId)).toEqual(['a2']);
  });

  it('writes off two services of one visit as two lines and reverses a surplus', () => {
    const items = [item(), item({ id: 'i2' })];
    expect(planVisitSync(booking(BookingStatus.COMPLETED), items, []).record).toHaveLength(2);
    expect(
      planVisitSync(booking(BookingStatus.COMPLETED), [item()], [visit(), visit()]).reverse,
    ).toEqual([{ bookingItemId: 'i1', accountId: 'a1' }]);
  });

  it('reverses lines of an item that is no longer in the booking', () => {
    expect(
      planVisitSync(booking(BookingStatus.COMPLETED), [], [visit('gone')]).reverse,
    ).toEqual([{ bookingItemId: 'gone', accountId: 'a1' }]);
  });
});
