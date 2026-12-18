import { describe, expect, it } from 'vitest';
import { isForeignKeyViolationOf } from './foreign-key-violation.js';
import { PrismaErrorCode } from './prisma-error-codes.js';

const violation = (index: string) => ({
  code: PrismaErrorCode.FOREIGN_KEY_VIOLATION,
  meta: { driverAdapterError: { cause: { constraint: { index } } } },
});

describe('isForeignKeyViolationOf', () => {
  it('matches the constraint by its name', () => {
    expect(isForeignKeyViolationOf(violation('A_fkey'), ['A_fkey', 'B_fkey'])).toBe(true);
  });

  it('another constraint or another error is not it', () => {
    expect(isForeignKeyViolationOf(violation('C_fkey'), ['A_fkey'])).toBe(false);
    expect(isForeignKeyViolationOf({ code: 'P2002' }, ['A_fkey'])).toBe(false);
    expect(isForeignKeyViolationOf(new Error('A_fkey'), ['A_fkey'])).toBe(false);
  });
});
