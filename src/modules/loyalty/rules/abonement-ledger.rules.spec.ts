import { Prisma } from '@prisma/client';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AbonementCounterMode } from '../enums/abonement-counter-mode.enum.js';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';
import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';
import { AbonementLedgerPlan } from '../interfaces/abonement-ledger-plan.interface.js';
import { AbonementLedgerState } from '../interfaces/abonement-ledger-state.interface.js';
import {
  abonementVisitPrices,
  planAbonementExpire,
  planAbonementExtend,
  planAbonementIssue,
  planAbonementMark,
  planAbonementVisit,
  planAbonementVisitReversal,
  planAbonementVoid,
  planAbonementWriteOff,
} from './abonement-ledger.rules.js';

const d = (value: string | number) => new Prisma.Decimal(value);
const { ACTIVE, USED, EXPIRED, VOIDED } = LoyaltyAccountStatus;

function state(
  counters: { id: string; balance: number; visitPrice: string }[],
  value: string,
  status: LoyaltyAccountStatus = ACTIVE,
): AbonementLedgerState {
  return {
    status,
    balance: d(counters.reduce((sum, row) => sum + row.balance, 0)),
    value: d(value),
    counters: counters.map((row) => ({
      ...row,
      visitPrice: d(row.visitPrice),
    })),
  };
}

/** The next state from a plan, as the ledger service saves it. */
const next = (plan: AbonementLedgerPlan): AbonementLedgerState => plan;

const lines = (plan: AbonementLedgerPlan) =>
  plan.entries.map((entry) => [
    entry.kind,
    entry.counterId,
    entry.amount.toNumber(),
    entry.value.toFixed(2),
    entry.balanceAfter.toNumber(),
  ]);

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return (error as { errorCode: string }).errorCode;
  }
  return null;
};

describe('abonementVisitPrices', () => {
  it('SHARED: price / visits rounded down to the kopeck', () => {
    expect(
      abonementVisitPrices(d(100), AbonementCounterMode.SHARED, [
        { visits: 3, regularPrice: d(0) },
      ]).map(String),
    ).toEqual(['33.33']);
  });

  it('PER_SERVICE: by visits x regular price, rounded down (450 BYN, 10 LPG at 40, 5 wraps at 50)', () => {
    expect(
      abonementVisitPrices(d(450), AbonementCounterMode.PER_SERVICE, [
        { visits: 10, regularPrice: d(40) },
        { visits: 5, regularPrice: d(50) },
      ]).map((price) => price.toFixed(2)),
    ).toEqual(['27.69', '34.61']);
  });

  it('PER_SERVICE without regular prices splits by visits', () => {
    expect(
      abonementVisitPrices(d(90), AbonementCounterMode.PER_SERVICE, [
        { visits: 2, regularPrice: d(0) },
        { visits: 1, regularPrice: d(0) },
      ]).map((price) => price.toFixed(2)),
    ).toEqual(['30.00', '30.00']);
  });
});

describe('abonement journal', () => {
  it('ISSUE: all visits and the price', () => {
    const plan = planAbonementIssue(d(100), 3);
    expect(plan.status).toBe(ACTIVE);
    expect(lines(plan)).toEqual([
      [LoyaltyEntryKind.ISSUE, null, 3, '100.00', 3],
    ]);
  });

  it('100 BYN for 3 visits closes to the kopeck: 33.33, 33.33, 33.34', () => {
    let current = state([{ id: 'c', balance: 3, visitPrice: '33.33' }], '100');
    const values: string[] = [];
    for (let i = 0; i < 3; i++) {
      const plan = planAbonementVisit(current, 'c', d('33.33'));
      values.push(plan.entries[0].value.neg().toFixed(2));
      current = next(plan);
    }
    expect(values).toEqual(['33.33', '33.33', '33.34']);
    expect(current.status).toBe(USED);
    expect(current.value.toFixed(2)).toBe('0.00');
    expect(current.counters[0].balance).toBe(0);
  });

  it('VISIT on a counter without visits - ABONEMENT_NOT_ENOUGH_VISITS; on a closed one - ABONEMENT_CLOSED', () => {
    const empty = state(
      [
        { id: 'a', balance: 0, visitPrice: '10' },
        { id: 'b', balance: 2, visitPrice: '10' },
      ],
      '20',
    );
    expect(code(() => planAbonementVisit(empty, 'a', d(10)))).toBe(
      ErrorCode.ABONEMENT_NOT_ENOUGH_VISITS.code,
    );
    expect(
      code(() => planAbonementVisit({ ...empty, status: EXPIRED }, 'b', d(10))),
    ).toBe(ErrorCode.ABONEMENT_CLOSED.code);
  });

  it('PER_SERVICE: the last visit of the account, not of a counter, takes the money left', () => {
    let current = state(
      [
        { id: 'lpg', balance: 1, visitPrice: '27.69' },
        { id: 'wrap', balance: 1, visitPrice: '34.61' },
      ],
      '62.31',
    );
    const first = planAbonementVisit(current, 'lpg', d('27.69'));
    expect(lines(first)).toEqual([
      [LoyaltyEntryKind.VISIT, 'lpg', -1, '-27.69', 1],
    ]);
    current = next(first);
    const last = planAbonementVisit(current, 'wrap', d('34.61'));
    expect(lines(last)).toEqual([
      [LoyaltyEntryKind.VISIT, 'wrap', -1, '-34.62', 0],
    ]);
    expect(last.status).toBe(USED);
  });

  it('VISIT_REVERSAL returns exactly the money taken and makes USED ACTIVE', () => {
    const used = state(
      [{ id: 'c', balance: 0, visitPrice: '33.33' }],
      '0',
      USED,
    );
    const plan = planAbonementVisitReversal(used, 'c', d('33.34'));
    expect(lines(plan)).toEqual([
      [LoyaltyEntryKind.VISIT_REVERSAL, 'c', 1, '33.34', 1],
    ]);
    expect(plan.status).toBe(ACTIVE);
    expect(plan.value.toFixed(2)).toBe('33.34');
  });

  it('VISIT_REVERSAL on EXPIRED or VOIDED burns the visit right after', () => {
    const expired = state(
      [{ id: 'c', balance: 0, visitPrice: '10' }],
      '0',
      EXPIRED,
    );
    expect(lines(planAbonementVisitReversal(expired, 'c', d(10)))).toEqual([
      [LoyaltyEntryKind.VISIT_REVERSAL, 'c', 1, '10.00', 1],
      [LoyaltyEntryKind.EXPIRE, 'c', -1, '-10.00', 0],
    ]);
    const voided = planAbonementVisitReversal(
      { ...expired, status: VOIDED },
      'c',
      d(10),
    );
    expect(voided.entries[1].kind).toBe(LoyaltyEntryKind.VOID);
    expect(voided.status).toBe(VOIDED);
  });

  it('VISIT_REVERSAL after the last day burns it, the status by what is left', () => {
    const held = state([{ id: 'c', balance: 1, visitPrice: '10' }], '10');
    const plan = planAbonementVisitReversal(held, 'c', d(10), true);
    expect(plan.entries.map((entry) => entry.kind)).toEqual([
      LoyaltyEntryKind.VISIT_REVERSAL,
      LoyaltyEntryKind.EXPIRE,
    ]);
    expect(plan.status).toBe(ACTIVE);
    expect(plan.balance.toNumber()).toBe(1);
  });

  it('WRITE_OFF: N visits at the counter price; more than the balance - { free }', () => {
    const current = state([{ id: 'c', balance: 5, visitPrice: '45' }], '225');
    expect(lines(planAbonementWriteOff(current, 'c', 2))).toEqual([
      [LoyaltyEntryKind.WRITE_OFF, 'c', -2, '-90.00', 3],
    ]);
    expect(code(() => planAbonementWriteOff(current, 'c', 6))).toBe(
      ErrorCode.ABONEMENT_NOT_ENOUGH_VISITS.code,
    );
  });

  it('EXPIRE burns per counter what bookings do not hold; EXPIRED only without a reserve', () => {
    const current = state(
      [
        { id: 'a', balance: 2, visitPrice: '10' },
        { id: 'b', balance: 1, visitPrice: '20' },
      ],
      '40',
    );
    const all = planAbonementExpire(current)!;
    expect(lines(all)).toEqual([
      [LoyaltyEntryKind.EXPIRE, 'a', -2, '-20.00', 1],
      [LoyaltyEntryKind.EXPIRE, 'b', -1, '-20.00', 0],
    ]);
    expect(all.status).toBe(EXPIRED);
    const held = planAbonementExpire(current, new Map([['a', 1]]))!;
    expect(lines(held)).toEqual([
      [LoyaltyEntryKind.EXPIRE, 'a', -1, '-10.00', 2],
      [LoyaltyEntryKind.EXPIRE, 'b', -1, '-20.00', 1],
    ]);
    expect(held.status).toBe(ACTIVE);
    expect(
      planAbonementExpire(
        current,
        new Map([
          ['a', 2],
          ['b', 1],
        ]),
      ),
    ).toBeNull();
    expect(planAbonementExpire({ ...current, status: USED })).toBeNull();
  });

  it('EXPIRE of an abonement without visits makes it USED without a line', () => {
    const plan = planAbonementExpire(
      state([{ id: 'a', balance: 0, visitPrice: '10' }], '0'),
    )!;
    expect(plan.status).toBe(USED);
    expect(plan.entries).toEqual([]);
  });

  it('VOID: per counter, the last line takes the money left; without visits one zero line', () => {
    const current = state(
      [
        { id: 'a', balance: 2, visitPrice: '33.33' },
        { id: 'b', balance: 1, visitPrice: '10' },
      ],
      '76.67',
    );
    const plan = planAbonementVoid(current)!;
    expect(lines(plan)).toEqual([
      [LoyaltyEntryKind.VOID, 'a', -2, '-66.66', 1],
      [LoyaltyEntryKind.VOID, 'b', -1, '-10.01', 0],
    ]);
    expect(plan.status).toBe(VOIDED);
    const usedUp = planAbonementVoid(
      state([{ id: 'a', balance: 0, visitPrice: '10' }], '0', USED),
    )!;
    expect(lines(usedUp)).toEqual([
      [LoyaltyEntryKind.VOID, null, 0, '0.00', 0],
    ]);
    expect(planAbonementVoid({ ...current, status: VOIDED })).toBeNull();
  });

  it('EXTEND of EXPIRED returns the burnt visits and money per counter', () => {
    const expired = state(
      [
        { id: 'a', balance: 0, visitPrice: '10' },
        { id: 'b', balance: 0, visitPrice: '20' },
      ],
      '0',
      EXPIRED,
    );
    const plan = planAbonementExtend(expired, [
      { counterId: 'a', visits: 2, value: d(20) },
      { counterId: 'b', visits: 1, value: d(20) },
    ]);
    expect(lines(plan)).toEqual([
      [LoyaltyEntryKind.EXTEND, 'a', 2, '20.00', 2],
      [LoyaltyEntryKind.EXTEND, 'b', 1, '20.00', 3],
    ]);
    expect(plan.status).toBe(ACTIVE);
    expect(plan.value.toFixed(2)).toBe('40.00');
  });

  it('EXTEND without burnt visits is one zero line; VOIDED - ABONEMENT_CLOSED', () => {
    const active = state([{ id: 'a', balance: 2, visitPrice: '10' }], '20');
    expect(lines(planAbonementExtend(active, []))).toEqual([
      [LoyaltyEntryKind.EXTEND, null, 0, '0.00', 2],
    ]);
    expect(
      planAbonementExtend(
        state([{ id: 'a', balance: 0, visitPrice: '10' }], '0', EXPIRED),
        [],
      ).status,
    ).toBe(USED);
    expect(
      code(() => planAbonementExtend({ ...active, status: VOIDED }, [])),
    ).toBe(ErrorCode.ABONEMENT_CLOSED.code);
  });

  it('START, FREEZE and CLIENT_LINKED are zero lines of an ACTIVE abonement only', () => {
    const active = state([{ id: 'a', balance: 2, visitPrice: '10' }], '20');
    expect(lines(planAbonementMark(active, LoyaltyEntryKind.FREEZE))).toEqual([
      [LoyaltyEntryKind.FREEZE, null, 0, '0.00', 2],
    ]);
    expect(
      code(() =>
        planAbonementMark(
          { ...active, status: USED },
          LoyaltyEntryKind.CLIENT_LINKED,
        ),
      ),
    ).toBe(ErrorCode.ABONEMENT_CLOSED.code);
  });
});

describe('money left of a plan', () => {
  /** `valueLeft` the service saves equals the money before plus every line it writes. */
  const converges = (before: AbonementLedgerState, plan: AbonementLedgerPlan) =>
    expect(
      plan.value.toFixed(2),
    ).toBe(
      plan.entries
        .reduce((sum, entry) => sum.plus(entry.value), before.value)
        .toFixed(2),
    );

  it('matches the journal after every operation of a life', () => {
    const issue = planAbonementIssue(d('450'), 10);
    converges(state([], '0'), issue);
    let current = state(
      [
        { id: 'a', balance: 6, visitPrice: '40.00' },
        { id: 'b', balance: 4, visitPrice: '52.50' },
      ],
      issue.value.toString(),
    );
    const steps: ((from: AbonementLedgerState) => AbonementLedgerPlan | null)[] = [
      (from) => planAbonementMark(from, LoyaltyEntryKind.START),
      (from) => planAbonementVisit(from, 'a', d('40.00')),
      (from) => planAbonementWriteOff(from, 'b', 2),
      (from) => planAbonementVisitReversal(from, 'a', d('40.00')),
      (from) => planAbonementMark(from, LoyaltyEntryKind.FREEZE),
      (from) => planAbonementExpire(from, new Map([['a', 1]])),
      (from) => planAbonementVisitReversal(from, 'b', d('52.50'), true),
      (from) => planAbonementExpire(from),
      (from) =>
        planAbonementExtend(from, [
          { counterId: 'a', visits: 6, value: d('240.00') },
          { counterId: 'b', visits: 2, value: d('105.00') },
        ]),
      (from) => planAbonementVisit(from, 'b', d('52.50')),
      (from) => planAbonementVoid(from),
    ];
    for (const step of steps) {
      const plan = step(current);
      if (!plan) continue;
      converges(current, plan);
      current = next(plan);
    }
    expect(current.status).toBe(VOIDED);
    expect(current.value.toFixed(2)).toBe('0.00');
  });
});
