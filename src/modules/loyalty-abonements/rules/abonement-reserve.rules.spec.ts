import { LoyaltyEntryKind } from '@prisma/client';
import { netVisitsByItem } from './abonement-reserve.rules.js';

describe('netVisitsByItem', () => {
  it('nets VISIT against VISIT_REVERSAL per item and ignores other kinds', () => {
    const net = netVisitsByItem([
      { bookingItemId: 'i1', kind: LoyaltyEntryKind.VISIT },
      { bookingItemId: 'i1', kind: LoyaltyEntryKind.VISIT_REVERSAL },
      { bookingItemId: 'i2', kind: LoyaltyEntryKind.VISIT },
      { bookingItemId: 'i2', kind: LoyaltyEntryKind.WRITE_OFF },
      { bookingItemId: null, kind: LoyaltyEntryKind.VISIT },
    ]);
    expect(net).toEqual(new Map([['i1', 0], ['i2', 1]]));
  });

  it('a visit written off again after a reversal counts once', () => {
    const net = netVisitsByItem([
      { bookingItemId: 'i1', kind: LoyaltyEntryKind.VISIT },
      { bookingItemId: 'i1', kind: LoyaltyEntryKind.VISIT_REVERSAL },
      { bookingItemId: 'i1', kind: LoyaltyEntryKind.VISIT },
    ]);
    expect(net.get('i1')).toBe(1);
  });
});
