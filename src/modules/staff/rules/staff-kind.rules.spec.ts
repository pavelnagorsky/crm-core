import { StaffKind } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { assertStaffHasPayroll } from './staff-kind.rules.js';

describe('assertStaffHasPayroll', () => {
  it('lets a person through', () => {
    expect(() => assertStaffHasPayroll(StaffKind.PERSON)).not.toThrow();
  });

  it('answers 409 for a resource', () => {
    expect(() => assertStaffHasPayroll(StaffKind.RESOURCE)).toThrowError(
      expect.objectContaining({ status: 409 }),
    );
  });
});
