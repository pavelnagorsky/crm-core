import { StaffKind } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { reviewedStaff } from './review-staff.rules.js';

describe('reviewedStaff', () => {
  it('keeps each person once and skips resources', () => {
    expect(
      reviewedStaff([
        { staffId: 's1', staffName: 'Анна', staffKind: StaffKind.PERSON },
        { staffId: 'r1', staffName: 'Пул 3', staffKind: StaffKind.RESOURCE },
        { staffId: 's1', staffName: 'Анна', staffKind: StaffKind.PERSON },
      ]),
    ).toEqual([{ staffId: 's1', staffName: 'Анна' }]);
  });

  it('gives no staff for a visit only on a resource', () => {
    expect(
      reviewedStaff([
        { staffId: 'r1', staffName: 'Пул 3', staffKind: StaffKind.RESOURCE },
      ]),
    ).toEqual([]);
  });
});
