import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';
import { AbonementFreezeState } from '../interfaces/abonement-freeze-state.interface.js';
import {
  assertCanFreeze,
  freezeUsage,
  inclusiveDays,
  planFreezeEnd,
} from './abonement-freeze.rules.js';

const base: AbonementFreezeState = {
  status: LoyaltyAccountStatus.ACTIVE,
  validFrom: '2026-12-01',
  validUntil: '2027-02-28',
  freezeMaxTimes: 2,
  freezeMaxDays: 14,
  freezes: [],
};

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return (error as { errorCode: string }).errorCode;
  }
  return null;
};

const value = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return (error as { payload: unknown }).payload;
  }
  return null;
};

describe('abonement freeze', () => {
  it('counts days inclusively', () => {
    expect(inclusiveDays('2026-12-10', '2026-12-16')).toBe(7);
    expect(inclusiveDays('2026-12-10', '2026-12-09')).toBe(0);
  });

  it('a freeze within the limits returns its days', () => {
    expect(
      assertCanFreeze(base, '2026-12-10', '2026-12-16', '2026-12-04'),
    ).toBe(7);
  });

  it('checks in the contract order', () => {
    const at = (
      state: Partial<AbonementFreezeState>,
      from = '2026-12-10',
      to = '2026-12-16',
    ) =>
      code(() =>
        assertCanFreeze({ ...base, ...state }, from, to, '2026-12-04'),
      );
    expect(at({ status: LoyaltyAccountStatus.USED })).toBe(
      ErrorCode.ABONEMENT_CLOSED.code,
    );
    expect(at({ validFrom: null, validUntil: null })).toBe(
      ErrorCode.ABONEMENT_NOT_STARTED.code,
    );
    expect(at({ freezeMaxTimes: 0, freezeMaxDays: 0 })).toBe(
      ErrorCode.ABONEMENT_FREEZE_DISABLED.code,
    );
    expect(at({}, '2026-12-03')).toBe(ErrorCode.VALIDATION_ERROR.code);
    expect(at({}, '2026-12-10', '2026-12-09')).toBe(
      ErrorCode.VALIDATION_ERROR.code,
    );
    expect(
      at({
        freezes: [
          { id: 'f', startDate: '2026-12-15', endDate: '2026-12-20', days: 6 },
        ],
      }),
    ).toBe(ErrorCode.ABONEMENT_FREEZE_OVERLAP.code);
  });

  it('limits of times and days, a cancelled freeze does not count', () => {
    const freezes = [
      { id: 'f1', startDate: '2026-12-05', endDate: '2026-12-06', days: 2 },
      { id: 'f2', startDate: '2026-12-07', endDate: '2026-12-08', days: 2 },
    ];
    expect(
      value(() =>
        assertCanFreeze(
          { ...base, freezes },
          '2026-12-20',
          '2026-12-21',
          '2026-12-04',
        ),
      ),
    ).toEqual({ usedTimes: 2, maxTimes: 2 });
    const cancelled = [{ ...freezes[0], days: 0 }];
    expect(freezeUsage({ freezes: cancelled })).toEqual({
      usedTimes: 0,
      usedDays: 0,
    });
    expect(
      value(() =>
        assertCanFreeze(
          { ...base, freezes: [freezes[0]] },
          '2026-12-20',
          '2027-01-03',
          '2026-12-04',
        ),
      ),
    ).toEqual({ usedDays: 2, maxDays: 14, left: 12 });
  });

  it('early end moves the last day back by the days not used; start - 1 cancels', () => {
    const freeze = { startDate: '2026-12-10', endDate: '2026-12-16', days: 7 };
    expect(planFreezeEnd(freeze, '2026-12-12')).toEqual({
      endDate: '2026-12-12',
      days: 3,
      shiftDays: -4,
    });
    expect(planFreezeEnd(freeze, '2026-12-09')).toEqual({
      endDate: '2026-12-09',
      days: 0,
      shiftDays: -7,
    });
    expect(code(() => planFreezeEnd(freeze, '2026-12-08'))).toBe(
      ErrorCode.VALIDATION_ERROR.code,
    );
    expect(code(() => planFreezeEnd(freeze, '2026-12-17'))).toBe(
      ErrorCode.VALIDATION_ERROR.code,
    );
  });
});
