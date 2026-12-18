import { StaffKind } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { bookingLineSeller } from './booking-line-seller.rules.js';

describe('bookingLineSeller', () => {
  it('names the person as the seller', () => {
    expect(
      bookingLineSeller({ staffId: 's1', staffName: 'Анна', staffKind: StaffKind.PERSON }),
    ).toEqual({ sellerStaffId: 's1', sellerName: 'Анна' });
  });

  it('leaves a resource without a seller', () => {
    expect(
      bookingLineSeller({ staffId: 's2', staffName: 'Пул 3', staffKind: StaffKind.RESOURCE }),
    ).toEqual({ sellerStaffId: null, sellerName: null });
  });
});
