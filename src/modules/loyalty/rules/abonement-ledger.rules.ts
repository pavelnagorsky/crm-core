import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AbonementCounterMode } from '../enums/abonement-counter-mode.enum.js';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';
import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';
import { AbonementBurntVisits } from '../interfaces/abonement-burnt-visits.interface.js';
import { AbonementCounterState } from '../interfaces/abonement-counter-state.interface.js';
import { AbonementLedgerPlan } from '../interfaces/abonement-ledger-plan.interface.js';
import { AbonementLedgerState } from '../interfaces/abonement-ledger-state.interface.js';
import { AbonementPlannedEntry } from '../interfaces/abonement-planned-entry.interface.js';
import { AbonementVisitPriceLine } from '../interfaces/abonement-visit-price-line.interface.js';

/**
 * Journal rules of an abonement (docs/loyalty-stage3-api.md, sections 1 and 6): `amount` counts
 * visits, `value` the money. A counter balance is its initial visits plus the amounts of its lines;
 * the account balance is the sum of the counters. The line after which the account has no
 * visits left (VISIT, WRITE_OFF, EXPIRE, VOID) takes the whole money left, so the liability
 * closes to the kopeck: 100 BYN for 3 visits is 33.33, 33.33, 33.34. Pure functions: the ledger
 * service applies the plans under the account lock.
 */

const ZERO = new Prisma.Decimal(0);
const { ACTIVE, USED, EXPIRED, VOIDED } = LoyaltyAccountStatus;

function closed(): AppException {
  return new AppException(ErrorCode.ABONEMENT_CLOSED, HttpStatus.CONFLICT);
}

function notEnough(free: number): AppException {
  return new AppException(
    ErrorCode.ABONEMENT_NOT_ENOUGH_VISITS,
    HttpStatus.CONFLICT,
    { free },
  );
}

function wholeVisits(visits: number): void {
  if (!Number.isInteger(visits) || visits <= 0)
    throw new RangeError(
      `Abonement visits must be a positive integer: ${visits}`,
    );
}

/** Price of one visit rounded down to the kopeck. */
function floorKopeck(amount: Prisma.Decimal): Prisma.Decimal {
  return amount.toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN);
}

/**
 * Visit prices of the counters, in line order. SHARED: price / visits. PER_SERVICE: the price is
 * split in proportion to visits × regular price of the lines (with no regular prices at all, by
 * visits). Rounded down to the kopeck; the last line of the account takes what is left.
 * Example: 450 for 10 LPG at 40 and 5 wraps at 50 - 27.69 and 34.61.
 */
export function abonementVisitPrices(
  price: Prisma.Decimal,
  mode: AbonementCounterMode,
  lines: readonly AbonementVisitPriceLine[],
): Prisma.Decimal[] {
  for (const line of lines) wholeVisits(line.visits);
  if (mode === AbonementCounterMode.SHARED)
    return lines.map((line) => floorKopeck(price.div(line.visits)));
  const weights = lines.map((line) => line.regularPrice.times(line.visits));
  const base = weights.reduce((sum, weight) => sum.plus(weight), ZERO);
  if (base.isZero()) {
    const visits = lines.reduce((sum, line) => sum + line.visits, 0);
    return lines.map(() => floorKopeck(price.div(visits)));
  }
  return lines.map((line, index) =>
    floorKopeck(price.times(weights[index]).div(base).div(line.visits)),
  );
}

/** A planner that appends lines and keeps the state after them. */
class Planner {
  private readonly counters: AbonementCounterState[];
  private balance: Prisma.Decimal;
  private value: Prisma.Decimal;
  readonly entries: AbonementPlannedEntry[] = [];

  constructor(state: AbonementLedgerState) {
    this.counters = state.counters.map((counter) => ({ ...counter }));
    this.balance = state.balance;
    this.value = state.value;
  }

  counter(counterId: string): AbonementCounterState {
    const counter = this.counters.find((row) => row.id === counterId);
    if (!counter)
      throw new AppException(
        ErrorCode.ABONEMENT_NOT_FOUND,
        HttpStatus.NOT_FOUND,
        {
          counterId,
        },
      );
    return counter;
  }

  /** Visits off a counter; the money is visits × `visitPrice`, or all that is left on the last visit. */
  takeVisits(
    kind: LoyaltyEntryKind,
    counter: AbonementCounterState,
    visits: number,
    visitPrice: Prisma.Decimal,
  ): Prisma.Decimal {
    counter.balance -= visits;
    this.balance = this.balance.minus(visits);
    const wanted = visitPrice.times(visits);
    const value =
      this.balance.isZero() || wanted.gt(this.value) ? this.value : wanted;
    this.value = this.value.minus(value);
    this.push(kind, counter.id, -visits, value.neg());
    return value;
  }

  /** Visits back to a counter with the exact money they took. */
  giveVisits(
    kind: LoyaltyEntryKind,
    counter: AbonementCounterState,
    visits: number,
    value: Prisma.Decimal,
  ): void {
    counter.balance += visits;
    this.balance = this.balance.plus(visits);
    this.value = this.value.plus(value);
    this.push(kind, counter.id, visits, value);
  }

  /** A line of the whole account without visits or money (START, FREEZE, EXTEND, CLIENT_LINKED, VOID). */
  mark(kind: LoyaltyEntryKind): void {
    this.push(kind, null, 0, ZERO);
  }

  plan(status: LoyaltyAccountStatus): AbonementLedgerPlan {
    return {
      status,
      balance: this.balance,
      value: this.value,
      counters: this.counters,
      entries: this.entries,
    };
  }

  get visitsLeft(): Prisma.Decimal {
    return this.balance;
  }

  get counterStates(): AbonementCounterState[] {
    return this.counters;
  }

  private push(
    kind: LoyaltyEntryKind,
    counterId: string | null,
    visits: number,
    value: Prisma.Decimal,
  ): void {
    this.entries.push({
      kind,
      counterId,
      amount: new Prisma.Decimal(visits),
      balanceAfter: this.balance,
      value,
    });
  }
}

/** USED when no visits are left, ACTIVE otherwise. */
function afterSpending(planner: Planner): LoyaltyAccountStatus {
  return planner.visitsLeft.isZero() ? USED : ACTIVE;
}

/** Sale: all visits and the price, ACTIVE. The ISSUE line belongs to no counter. */
export function planAbonementIssue(
  price: Prisma.Decimal,
  visits: number,
): AbonementLedgerPlan {
  wholeVisits(visits);
  if (!price.isFinite() || price.lte(0))
    throw new RangeError(
      `Abonement price must be positive: ${price.toString()}`,
    );
  const balance = new Prisma.Decimal(visits);
  return {
    status: ACTIVE,
    balance,
    value: price,
    counters: [],
    entries: [
      {
        kind: LoyaltyEntryKind.ISSUE,
        counterId: null,
        amount: balance,
        balanceAfter: balance,
        value: price,
      },
    ],
  };
}

/** A zero line of the whole account: START, FREEZE (the last day moves), EXTEND without visits back. */
export function planAbonementMark(
  state: AbonementLedgerState,
  kind:
    | typeof LoyaltyEntryKind.START
    | typeof LoyaltyEntryKind.FREEZE
    | typeof LoyaltyEntryKind.CLIENT_LINKED,
): AbonementLedgerPlan {
  if (state.status !== ACTIVE) throw closed();
  const planner = new Planner(state);
  planner.mark(kind);
  return planner.plan(state.status);
}

/**
 * VISIT of a booking item: -1 visit of the counter, the money of the item visit price (all that
 * is left on the last visit). Only ACTIVE (409 ABONEMENT_CLOSED); a counter without visits - 409
 * ABONEMENT_NOT_ENOUGH_VISITS `{ free: 0 }`.
 */
export function planAbonementVisit(
  state: AbonementLedgerState,
  counterId: string,
  visitPrice: Prisma.Decimal,
): AbonementLedgerPlan {
  if (state.status !== ACTIVE) throw closed();
  const planner = new Planner(state);
  const counter = planner.counter(counterId);
  if (counter.balance < 1) throw notEnough(0);
  planner.takeVisits(LoyaltyEntryKind.VISIT, counter, 1, visitPrice);
  return planner.plan(afterSpending(planner));
}

/**
 * WRITE_OFF by hand: -N visits of the counter at its visit price. Only ACTIVE; more than the
 * counter balance - 409 ABONEMENT_NOT_ENOUGH_VISITS `{ free }` (the reserve is the caller's).
 */
export function planAbonementWriteOff(
  state: AbonementLedgerState,
  counterId: string,
  visits: number,
): AbonementLedgerPlan {
  wholeVisits(visits);
  if (state.status !== ACTIVE) throw closed();
  const planner = new Planner(state);
  const counter = planner.counter(counterId);
  if (counter.balance < visits) throw notEnough(counter.balance);
  planner.takeVisits(
    LoyaltyEntryKind.WRITE_OFF,
    counter,
    visits,
    counter.visitPrice,
  );
  return planner.plan(afterSpending(planner));
}

/**
 * VISIT_REVERSAL: +1 visit with exactly the money the reversed VISIT took. USED becomes ACTIVE.
 * On EXPIRED or VOIDED the visit is written off right after by EXPIRE or VOID of the same visit
 * and money: the client gets nothing back. `pastValidity` (the term is over, the expiry job has
 * not run or waits for reserved visits) burns it the same way and keeps the status by what is left.
 */
export function planAbonementVisitReversal(
  state: AbonementLedgerState,
  counterId: string,
  value: Prisma.Decimal,
  pastValidity = false,
): AbonementLedgerPlan {
  const planner = new Planner(state);
  const counter = planner.counter(counterId);
  planner.giveVisits(LoyaltyEntryKind.VISIT_REVERSAL, counter, 1, value);
  if (state.status === EXPIRED || state.status === VOIDED) {
    planner.takeVisits(
      state.status === EXPIRED
        ? LoyaltyEntryKind.EXPIRE
        : LoyaltyEntryKind.VOID,
      counter,
      1,
      value,
    );
    return planner.plan(state.status);
  }
  if (pastValidity) {
    planner.takeVisits(LoyaltyEntryKind.EXPIRE, counter, 1, value);
    return planner.plan(planner.visitsLeft.isZero() ? EXPIRED : ACTIVE);
  }
  return planner.plan(ACTIVE);
}

/**
 * End of term of an ACTIVE abonement: EXPIRE per counter of its visits not held by bookings
 * (`reserved` by counter id). EXPIRED when nothing is held; otherwise it stays ACTIVE until the
 * held visits are written off or come back. USED without a line when no visits are left. Null
 * when nothing changes (not ACTIVE, or every visit left is held).
 */
export function planAbonementExpire(
  state: AbonementLedgerState,
  reserved: ReadonlyMap<string, number> = new Map(),
): AbonementLedgerPlan | null {
  if (state.status !== ACTIVE) return null;
  const planner = new Planner(state);
  if (planner.visitsLeft.isZero()) return planner.plan(USED);
  for (const counter of planner.counterStates) {
    const free = counter.balance - Math.max(0, reserved.get(counter.id) ?? 0);
    if (free > 0)
      planner.takeVisits(
        LoyaltyEntryKind.EXPIRE,
        counter,
        free,
        counter.visitPrice,
      );
  }
  if (!planner.entries.length) return null;
  return planner.plan(planner.visitsLeft.isZero() ? EXPIRED : ACTIVE);
}

/**
 * Void (sale void, «Вернуть»): VOID per counter of its visits, the last line takes the money left.
 * An abonement without visits (USED, EXPIRED) gets one zero VOID line: it carries the refund.
 * Null when it is already VOIDED.
 */
export function planAbonementVoid(
  state: AbonementLedgerState,
): AbonementLedgerPlan | null {
  if (state.status === VOIDED) return null;
  const planner = new Planner(state);
  for (const counter of planner.counterStates)
    if (counter.balance > 0)
      planner.takeVisits(
        LoyaltyEntryKind.VOID,
        counter,
        counter.balance,
        counter.visitPrice,
      );
  if (!planner.entries.length) planner.mark(LoyaltyEntryKind.VOID);
  return planner.plan(VOIDED);
}

/**
 * Extension. An EXPIRED abonement gets back what burnt since its last extension (EXTEND per
 * counter with the visits and money of its EXPIRE lines) and becomes ACTIVE; otherwise one zero
 * EXTEND line, an EXPIRED one without visits becomes USED. Not on VOIDED (409 ABONEMENT_CLOSED).
 */
export function planAbonementExtend(
  state: AbonementLedgerState,
  burnt: readonly AbonementBurntVisits[],
): AbonementLedgerPlan {
  if (state.status === VOIDED) throw closed();
  const planner = new Planner(state);
  if (state.status === EXPIRED)
    for (const row of burnt)
      if (row.visits > 0)
        planner.giveVisits(
          LoyaltyEntryKind.EXTEND,
          planner.counter(row.counterId),
          row.visits,
          row.value,
        );
  if (planner.entries.length) return planner.plan(ACTIVE);
  planner.mark(LoyaltyEntryKind.EXTEND);
  return planner.plan(
    state.status === EXPIRED
      ? planner.visitsLeft.gt(0)
        ? ACTIVE
        : USED
      : state.status,
  );
}
