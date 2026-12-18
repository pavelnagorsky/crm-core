import { StaffKind } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { assertKindCount, assertStaffHasPayroll } from './staff-kind.rules.js';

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

describe('assertKindCount', () => {
  it('creates several resources, one person', () => {
    expect(() => assertKindCount(StaffKind.RESOURCE, 3)).not.toThrow();
    expect(() => assertKindCount(StaffKind.PERSON, 1)).not.toThrow();
    expect(() => assertKindCount(StaffKind.PERSON, undefined)).not.toThrow();
  });

  it('answers 400 STAFF_PERSON_COUNT for several people', () => {
    expect(() => assertKindCount(StaffKind.PERSON, 2)).toThrowError(
      expect.objectContaining({
        status: 400,
        errorCode: ErrorCode.STAFF_PERSON_COUNT.code,
      }),
    );
  });
});
