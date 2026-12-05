import { BookingStatus, LoyaltyEntryKind } from '@prisma/client';
import {
  AbonementReserveCandidate,
  heldItems,
  netVisitsByItem,
  reservedByCounter,
} from './abonement-reserve.rules.js';

const candidate = (
  overrides: Partial<AbonementReserveCandidate> = {},
): AbonementReserveCandidate => ({
  bookingItemId: 'i1',
  bookingId: 'b1',
  accountId: 'a1',
  counterId: 'c1',
  startAt: new Date('2026-12-10T10:00:00Z'),
  status: BookingStatus.CONFIRMED,
  serviceTitle: 'Массаж',
  staffName: 'Анна',
  locationName: 'Центр',
  noShowWritesOff: null,
  ...overrides,
});

describe('abonement reserve', () => {
  it('holds future and completed-but-not-written-off items, not written-off ones', () => {
    const items = [
      candidate(),
      candidate({ bookingItemId: 'i2', status: BookingStatus.COMPLETED }),
      candidate({ bookingItemId: 'i3', status: BookingStatus.COMPLETED }),
    ];
    const net = netVisitsByItem([
      { bookingItemId: 'i3', kind: LoyaltyEntryKind.VISIT },
    ]);
    expect(heldItems(items, net).map((row) => row.bookingItemId)).toEqual(['i1', 'i2']);
  });

  it('a reversed visit holds again', () => {
    const net = netVisitsByItem([
      { bookingItemId: 'i1', kind: LoyaltyEntryKind.VISIT },
      { bookingItemId: 'i1', kind: LoyaltyEntryKind.VISIT_REVERSAL },
    ]);
    expect(heldItems([candidate()], net)).toHaveLength(1);
  });

  it('a no-show holds unless its decision keeps the visit', () => {
    const net = new Map<string, number>();
    expect(heldItems([candidate({ status: BookingStatus.NO_SHOW })], net)).toHaveLength(1);
    expect(
      heldItems([candidate({ status: BookingStatus.NO_SHOW, noShowWritesOff: false })], net),
    ).toHaveLength(0);
    expect(
      heldItems([candidate({ status: BookingStatus.NO_SHOW, noShowWritesOff: true })], net),
    ).toHaveLength(1);
  });

  it('counts held visits by counter', () => {
    expect(
      reservedByCounter([{ counterId: 'c1' }, { counterId: 'c1' }, { counterId: 'c2' }]),
    ).toEqual(new Map([['c1', 2], ['c2', 1]]));
  });
});
