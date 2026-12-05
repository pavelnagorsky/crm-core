import { thrown } from '../../loyalty-certificates/testing/thrown.js';
import { addYearsToDay, assertExtendTarget } from './account-extend.rules.js';

describe('assertExtendTarget', () => {
  it('accepts a day from today up to 3 years ahead, both ends included', () => {
    expect(() => assertExtendTarget('2026-11-20', '2026-11-20')).not.toThrow();
    expect(() => assertExtendTarget('2029-11-20', '2026-11-20')).not.toThrow();
  });

  it('a day before today leaves the certificate expired: 400 CERTIFICATE_EXTEND_NOT_LATER', () => {
    const error = thrown(() => assertExtendTarget('2026-11-19', '2026-11-20'));
    expect(error.getStatus()).toBe(400);
    expect(error.errorCode).toBe('CERTIFICATE_EXTEND_NOT_LATER');
  });

  it('more than 3 years ahead is a field error on validUntil', () => {
    const error = thrown(() => assertExtendTarget('2029-11-21', '2026-11-20'));
    expect(error.getStatus()).toBe(400);
    expect(error.errorCode).toBe('VALIDATION_ERROR');
    expect(error.payload).toEqual([
      { field: 'validUntil', error: expect.any(String) },
    ]);
  });
});

describe('addYearsToDay', () => {
  it('29 February goes to 28 February in a common year', () => {
    expect(addYearsToDay('2028-02-29', 3)).toBe('2031-02-28');
    expect(addYearsToDay('2026-11-20', 3)).toBe('2029-11-20');
  });
});
