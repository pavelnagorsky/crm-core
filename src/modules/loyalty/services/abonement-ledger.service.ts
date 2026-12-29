import { HttpStatus, Injectable } from '@nestjs/common';
import { AbonementFreeze, BrandCounterKind, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { actionNow } from '../../../shared/time/action-clock.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BrandCounterService } from '../../brand/counters/brand-counter.service.js';
import { LOYALTY_ACCOUNT_INCLUDE } from '../constants/loyalty-account.include.js';
import { AbonementCounterMode } from '../enums/abonement-counter-mode.enum.js';
import { AbonementStartMode } from '../enums/abonement-start-mode.enum.js';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';
import { LoyaltyAccountType } from '../enums/loyalty-account-type.enum.js';
import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';
import { ValidityUnit } from '../enums/validity-unit.enum.js';
import { AbonementBurntVisits } from '../interfaces/abonement-burnt-visits.interface.js';
import { AbonementFreezeResult } from '../interfaces/abonement-freeze-result.interface.js';
import { AbonementLedgerPlan } from '../interfaces/abonement-ledger-plan.interface.js';
import { AbonementLedgerState } from '../interfaces/abonement-ledger-state.interface.js';
import { AbonementVisitInput } from '../interfaces/abonement-visit-input.interface.js';
import { AbonementVisitResult } from '../interfaces/abonement-visit-result.interface.js';
import { AbonementVisitReversalInput } from '../interfaces/abonement-visit-reversal-input.interface.js';
import { AbonementWriteOffInput } from '../interfaces/abonement-write-off-input.interface.js';
import { AccountLedgerPart } from '../interfaces/account-ledger-part.interface.js';
import { EndAbonementFreezeInput } from '../interfaces/end-abonement-freeze-input.interface.js';
import { FreezeAbonementInput } from '../interfaces/freeze-abonement-input.interface.js';
import { IssueAbonementInput } from '../interfaces/issue-abonement-input.interface.js';
import { AbonementFreezePeriod } from '../interfaces/abonement-freeze-period.interface.js';
import { EntryLine } from '../interfaces/ledger-entry-line.interface.js';
import { LoyaltyAccountChange } from '../interfaces/loyalty-account-change.interface.js';
import { LoyaltyAccountWithLocations } from '../interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyEntryMeta } from '../interfaces/loyalty-entry-meta.interface.js';
import { StartAbonementInput } from '../interfaces/start-abonement-input.interface.js';
import { ABONEMENT_POLICY } from '../policies/abonement.policy.js';
import { assertCanFreeze, planFreezeEnd } from '../rules/abonement-freeze.rules.js';
import {
  planAbonementExpire,
  planAbonementExtend,
  planAbonementIssue,
  planAbonementMark,
  planAbonementVisit,
  planAbonementVisitReversal,
  planAbonementVoid,
  planAbonementWriteOff,
} from '../rules/abonement-ledger.rules.js';
import {
  certificateToday,
  isPastValidityAt,
  validUntilFrom,
} from '../rules/certificate-validity.rules.js';
import { clientLinkEntry } from '../rules/loyalty-ledger.rules.js';
import { soldAccount } from '../rules/loyalty-sale.rules.js';
import { LoyaltyJournalService } from './loyalty-journal.service.js';

/** Day "YYYY-MM-DD" of a date column. */
const day = (date: Date): string => TimeUtils.dateOnlyStr(date);

/**
 * Journal lines of an abonement (docs/loyalty-stage3-api.md): visits per counter, the money of each
 * line in `value`, its details, counters and freezes. The sale, the term, visits, write-off and
 * freezes, and its part of the operations every type has (`AccountLedgerPart`). Every method runs
 * in the caller's transaction and locks the abonement (404 ABONEMENT_NOT_FOUND).
 */
@Injectable()
export class AbonementLedgerService implements AccountLedgerPart {
  constructor(
    private readonly counters: BrandCounterService,
    private readonly journal: LoyaltyJournalService,
    private readonly db: DatabaseService,
  ) {}

  /**
   * A new ACTIVE abonement of a confirmed sale line: the account with the next abonement serial
   * number, its details and counters, ISSUE (visits and price), CLIENT_LINKED of the owner and,
   * with ON_SALE, START on the sale day in the location zone. ON_FIRST_VISIT gets its start
   * deadline: the sale day + startWithinDays - 1.
   */
  async issue(
    input: IssueAbonementInput,
  ): Promise<LoyaltyAccountWithLocations> {
    requireTransaction();
    const { terms } = input;
    const visits = terms.counters.reduce(
      (sum, counter) => sum + counter.visits,
      0,
    );
    const plan = planAbonementIssue(terms.price, visits);
    const serialNumber = await this.counters.next(
      input.brandId,
      BrandCounterKind.ABONEMENT,
    );
    const saleDay = certificateToday(input.issuedAt, input.timezone);
    const onSale = terms.startMode === AbonementStartMode.ON_SALE;
    const validUntil = onSale
      ? validUntilFrom(saleDay, terms.validityValue, terms.validityUnit)
      : null;
    const startDeadline =
      !onSale && terms.startWithinDays
        ? TimeUtils.addDaysStr(saleDay, terms.startWithinDays - 1)
        : null;
    const account = await this.db.loyaltyAccount.create({
      data: {
        brandId: input.brandId,
        type: LoyaltyAccountType.ABONEMENT,
        status: plan.status,
        clientId: input.clientId,
        clientLinkedAt: input.issuedAt,
        serialNumber,
        name: terms.name,
        initialAmount: plan.balance,
        balance: plan.balance,
        currency: input.currency,
        validUntil: validUntil ? TimeUtils.dateOnly(validUntil) : null,
        timezone: input.timezone,
        soldLocationId: input.soldLocationId,
        orderId: input.orderId,
        orderItemId: input.orderItemId,
        sellerStaffId: input.sellerStaffId,
        issuedAt: input.issuedAt,
        createdAt: actionNow(),
        abonement: {
          create: {
            templateId: terms.templateId,
            counterMode: terms.counterMode,
            price: terms.price,
            startMode: terms.startMode,
            startDeadline: startDeadline
              ? TimeUtils.dateOnly(startDeadline)
              : null,
            validFrom: onSale ? TimeUtils.dateOnly(saleDay) : null,
            validityValue: terms.validityValue,
            validityUnit: terms.validityUnit,
            freezeMaxTimes: terms.freezeMaxTimes,
            freezeMaxDays: terms.freezeMaxDays,
            valueLeft: plan.value,
          },
        },
        counters: {
          createMany: {
            data: terms.counters.map((counter, index) => ({
              templateLineId: counter.templateLineId,
              title: counter.title,
              initialVisits: counter.visits,
              balance: counter.visits,
              visitPrice: counter.visitPrice,
              sortOrder: index,
            })),
          },
        },
      },
      include: LOYALTY_ACCOUNT_INCLUDE,
    });
    const zero = new Prisma.Decimal(0);
    const lines: EntryLine[] = [
      ...plan.entries,
      {
        ...clientLinkEntry(plan.balance),
        clientId: input.clientId,
        value: zero,
      },
    ];
    if (onSale)
      lines.push({
        kind: LoyaltyEntryKind.START,
        amount: zero,
        balanceAfter: plan.balance,
        value: zero,
        validUntilTo: account.validUntil,
      });
    await this.journal.writeEntries(account, lines, {
      occurredAt: input.issuedAt,
      actor: input.actor,
      locationId: input.soldLocationId,
      orderId: input.orderId,
    });
    return account;
  }

  /**
   * START of the term of an ACTIVE abonement that has not started: validFrom is `startDay`, the
   * last day follows from the term snapshot. Nothing changes when the term already started.
   */
  async start(input: StartAbonementInput): Promise<LoyaltyAccountChange> {
    const account = await this.lockAbonement(input.accountId);
    const details = await this.details(account.id);
    if (details.validFrom) return { account, changed: false };
    const state = await this.state(account);
    return {
      account: await this.writeStart(account, state, details, input.startDay, {
        occurredAt: input.occurredAt,
        actor: input.actor,
      }),
      changed: true,
    };
  }

  /**
   * VISIT of a booking item: -1 visit of the counter, the money of the item visit price (all
   * that is left on the last visit of the account). The first visit of an abonement that has
   * not started starts its term on the visit day (START in the same transaction).
   */
  async recordVisit(input: AbonementVisitInput): Promise<AbonementVisitResult> {
    let account: LoyaltyAccountWithLocations = await this.lockAbonement(
      input.accountId,
    );
    const state = await this.state(account);
    const plan = planAbonementVisit(state, input.counterId, input.visitPrice);
    const details = await this.details(account.id);
    const meta: LoyaltyEntryMeta = {
      occurredAt: input.occurredAt,
      actor: input.actor,
      locationId: input.locationId,
      bookingId: input.bookingId,
    };
    const started = !details.validFrom;
    if (started)
      account = await this.writeStart(
        account,
        state,
        details,
        certificateToday(input.occurredAt, soldAccount(account).timezone),
        meta,
      );
    await this.writeLines(account, plan, meta, {
      bookingItemId: input.bookingItemId,
    });
    return { account: await this.save(account.id, state, plan, {}), started };
  }

  /**
   * VISIT_REVERSAL of a booking item: +1 visit with exactly the money its last VISIT took. On an
   * EXPIRED or VOIDED abonement, or after its last day, the visit burns right after (EXPIRE or
   * VOID). Nothing changes when the item has no visit written off (net of reversals).
   */
  async reverseVisit(
    input: AbonementVisitReversalInput,
  ): Promise<LoyaltyAccountChange> {
    const account = await this.lockAbonement(input.accountId);
    const lines = await this.db.loyaltyEntry.findMany({
      where: {
        accountId: account.id,
        bookingItemId: input.bookingItemId,
        kind: { in: [LoyaltyEntryKind.VISIT, LoyaltyEntryKind.VISIT_REVERSAL] },
      },
      orderBy: { createdAt: 'desc' },
      select: { kind: true, counterId: true, value: true },
    });
    const net = lines.reduce(
      (sum, line) => sum + (line.kind === LoyaltyEntryKind.VISIT ? 1 : -1),
      0,
    );
    const visit = lines.find((line) => line.kind === LoyaltyEntryKind.VISIT);
    if (net <= 0 || !visit?.counterId) return { account, changed: false };
    const state = await this.state(account);
    const plan = planAbonementVisitReversal(
      state,
      visit.counterId,
      (visit.value ?? new Prisma.Decimal(0)).neg(),
      isPastValidityAt(account, input.occurredAt),
    );
    await this.writeLines(
      account,
      plan,
      {
        occurredAt: input.occurredAt,
        actor: input.actor,
        locationId: input.locationId,
        bookingId: input.bookingId,
      },
      { bookingItemId: input.bookingItemId },
    );
    return {
      account: await this.save(account.id, state, plan, {}),
      changed: true,
    };
  }

  /**
   * WRITE_OFF by hand of `visits` of a counter (SHARED: its only counter; PER_SERVICE needs
   * counterId, 400). More than the free visits (balance - reserved) - 409
   * ABONEMENT_NOT_ENOUGH_VISITS `{ free }`.
   */
  async writeOff(
    input: AbonementWriteOffInput,
  ): Promise<LoyaltyAccountWithLocations> {
    const account = await this.lockAbonement(input.accountId);
    const state = await this.state(account);
    const details = await this.details(account.id);
    const counterId =
      input.counterId ??
      (details.counterMode === AbonementCounterMode.SHARED
        ? state.counters[0]?.id
        : undefined);
    if (!counterId)
      throw new AppException(
        ErrorCode.VALIDATION_ERROR,
        HttpStatus.BAD_REQUEST,
        [
          {
            field: 'counterId',
            error: 'counterId is required for a per-service abonement',
          },
        ],
      );
    const counter = state.counters.find((row) => row.id === counterId);
    const free = counter ? counter.balance - Math.max(0, input.reserved) : 0;
    if (counter && input.visits > free)
      throw new AppException(
        ErrorCode.ABONEMENT_NOT_ENOUGH_VISITS,
        HttpStatus.CONFLICT,
        {
          free: Math.max(0, free),
        },
      );
    const plan = planAbonementWriteOff(state, counterId, input.visits);
    await this.writeLines(
      account,
      plan,
      {
        occurredAt: input.occurredAt,
        actor: input.actor,
        locationId: input.locationId,
        reason: input.reason,
      },
      { idempotencyKey: input.idempotencyKey },
    );
    return this.save(account.id, state, plan, {});
  }

  /** A manual write-off with this request key was already written to the abonement. */
  async writeOffDone(
    accountId: string,
    idempotencyKey: string,
  ): Promise<boolean> {
    const entry = await this.db.loyaltyEntry.findUnique({
      where: { accountId_idempotencyKey: { accountId, idempotencyKey } },
      select: { id: true },
    });
    return entry !== null;
  }

  /** The freezes of the abonement as they stand (an early end shortens one), earliest first. */
  async freezePeriods(accountId: string): Promise<AbonementFreezePeriod[]> {
    const rows = await this.db.abonementFreeze.findMany({
      where: { accountId },
      orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
      select: { startDate: true, endDate: true },
    });
    return rows.map((row) => ({
      startDate: day(row.startDate),
      endDate: day(row.endDate),
    }));
  }

  /**
   * A freeze from `startDate` to `endDate` (days of the account zone): checks of
   * `assertCanFreeze`, the freeze row, FREEZE moving the last day later by its days.
   */
  async freeze(input: FreezeAbonementInput): Promise<AbonementFreezeResult> {
    requireTransaction();
    const account = await this.lockAbonement(input.accountId);
    const details = await this.details(account.id);
    const freezes = await this.db.abonementFreeze.findMany({
      where: { accountId: account.id },
      orderBy: { startDate: 'asc' },
    });
    const days = assertCanFreeze(
      {
        status: account.status,
        validFrom: details.validFrom ? day(details.validFrom) : null,
        validUntil: account.validUntil ? day(account.validUntil) : null,
        freezeMaxTimes: details.freezeMaxTimes,
        freezeMaxDays: details.freezeMaxDays,
        freezes: freezes.map((row) => ({
          id: row.id,
          startDate: day(row.startDate),
          endDate: day(row.endDate),
          days: row.days,
        })),
      },
      input.startDate,
      input.endDate,
      certificateToday(input.occurredAt, soldAccount(account).timezone),
    );
    const freeze = await this.db.abonementFreeze.create({
      data: {
        accountId: account.id,
        startDate: TimeUtils.dateOnly(input.startDate),
        endDate: TimeUtils.dateOnly(input.endDate),
        days,
        reason: input.reason,
        createdById: input.actor.id ?? null,
        createdByName: input.actor.name,
      },
    });
    const updated = await this.shiftValidity(account, freeze, days, {
      occurredAt: input.occurredAt,
      actor: input.actor,
      reason: input.reason,
    });
    return { account: updated, freeze, changed: true };
  }

  /**
   * Early end of a freeze (see `planFreezeEnd`): its days shrink and the last day moves back by
   * the days not used, with a FREEZE line of the negative shift. Bookings released by the freeze
   * do not come back. The same end changes nothing.
   */
  async endFreeze(
    input: EndAbonementFreezeInput,
  ): Promise<AbonementFreezeResult> {
    requireTransaction();
    const account = await this.lockAbonement(input.accountId);
    const current = await this.db.abonementFreeze.findFirst({
      where: { id: input.freezeId, accountId: account.id },
    });
    if (!current)
      throw new AppException(
        ErrorCode.ABONEMENT_NOT_FOUND,
        HttpStatus.NOT_FOUND,
        {
          freezeId: input.freezeId,
        },
      );
    if (account.status !== LoyaltyAccountStatus.ACTIVE)
      throw new AppException(ErrorCode.ABONEMENT_CLOSED, HttpStatus.CONFLICT);
    const plan = planFreezeEnd(
      {
        startDate: day(current.startDate),
        endDate: day(current.endDate),
        days: current.days,
      },
      input.endDate,
    );
    if (plan.shiftDays === 0)
      return { account, freeze: current, changed: false };
    const freeze = await this.db.abonementFreeze.update({
      where: { id: current.id },
      data: {
        endDate: TimeUtils.dateOnly(plan.endDate),
        days: plan.days,
        endedEarlyAt: new Date(),
      },
    });
    const updated = await this.shiftValidity(account, freeze, plan.shiftDays, {
      occurredAt: input.occurredAt,
      actor: input.actor,
    });
    return { account: updated, freeze, changed: true };
  }

  // ─── Part of the operations of every type ──────────────────────────────────

  /** Burns per counter only the visits not held by bookings; stays ACTIVE while any are held. */
  async expire(
    account: LoyaltyAccountWithLocations,
    meta: LoyaltyEntryMeta,
    reserved: ReadonlyMap<string, number>,
  ): Promise<LoyaltyAccountChange> {
    const state = await this.state(account);
    const plan = planAbonementExpire(state, reserved);
    if (!plan) return { account, changed: false };
    await this.writeLines(account, plan, meta);
    return {
      account: await this.save(account.id, state, plan, {}),
      changed: true,
    };
  }

  /** EXTEND; an EXPIRED abonement gets back per counter the visits that burnt since its last extension. */
  async extend(
    account: LoyaltyAccountWithLocations,
    validUntil: Date,
    meta: LoyaltyEntryMeta,
  ): Promise<LoyaltyAccountWithLocations> {
    const state = await this.state(account);
    const burnt =
      account.status === LoyaltyAccountStatus.EXPIRED
        ? await this.burntVisitsSinceLastExtend(account.id)
        : [];
    const plan = planAbonementExtend(state, burnt);
    await this.writeLines(account, plan, meta, {
      validUntilFrom: account.validUntil,
      validUntilTo: validUntil,
    });
    return this.save(account.id, state, plan, { validUntil });
  }

  /** VOID per counter, the money left on the last line with the refund; null when already VOIDED. */
  async void(
    account: LoyaltyAccountWithLocations,
    meta: LoyaltyEntryMeta,
    refundAmount: Prisma.Decimal | null,
  ): Promise<LoyaltyAccountWithLocations | null> {
    const state = await this.state(account);
    const plan = planAbonementVoid(state);
    if (!plan) return null;
    await this.writeLines(account, plan, meta, {}, refundAmount);
    return this.save(account.id, state, plan, {
      voidedAt: new Date(),
      voidReason: meta.reason ?? null,
    });
  }

  /**
   * Transfer to another client: only ACTIVE (409 ABONEMENT_CLOSED), never unlinked (400). The same
   * client changes nothing.
   */
  async changeClient(
    account: LoyaltyAccountWithLocations,
    clientId: string | null,
    meta: LoyaltyEntryMeta,
  ): Promise<LoyaltyAccountChange> {
    if (!clientId)
      throw new AppException(
        ErrorCode.VALIDATION_ERROR,
        HttpStatus.BAD_REQUEST,
        [{ field: 'clientId', error: 'an abonement always has its client' }],
      );
    const state = await this.state(account);
    const plan = planAbonementMark(state, LoyaltyEntryKind.CLIENT_LINKED);
    if (account.clientId === clientId) return { account, changed: false };
    await this.writeLines(account, plan, meta, { clientId });
    return {
      account: await this.save(account.id, state, plan, {
        clientId,
        clientLinkedAt: new Date(),
      }),
      changed: true,
    };
  }

  // ─── Internals ─────────────────────────────────────────────────────────────

  private lockAbonement(
    accountId: string,
  ): Promise<LoyaltyAccountWithLocations> {
    return this.journal.lock(ABONEMENT_POLICY, accountId);
  }

  private async details(accountId: string) {
    const details = await this.db.abonementDetails.findUnique({
      where: { accountId },
    });
    if (!details)
      throw new AppException(
        ErrorCode.ABONEMENT_NOT_FOUND,
        HttpStatus.NOT_FOUND,
        {
          accountId,
        },
      );
    return details;
  }

  /** Counters and the money left of a locked abonement. */
  private async state(account: {
    id: string;
    status: LoyaltyAccountStatus;
    balance: Prisma.Decimal;
  }): Promise<AbonementLedgerState> {
    const counters = await this.db.abonementCounter.findMany({
      where: { accountId: account.id },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, balance: true, visitPrice: true },
    });
    const { valueLeft } = await this.details(account.id);
    return {
      status: account.status,
      balance: account.balance,
      value: valueLeft,
      counters,
    };
  }

  /** START on `startDay`: validFrom, validUntil from the term snapshot, the START line. */
  private async writeStart(
    account: LoyaltyAccountWithLocations,
    state: AbonementLedgerState,
    details: { validityValue: number; validityUnit: ValidityUnit },
    startDay: string,
    meta: LoyaltyEntryMeta,
  ): Promise<LoyaltyAccountWithLocations> {
    requireTransaction();
    const plan = planAbonementMark(state, LoyaltyEntryKind.START);
    const validUntil = TimeUtils.dateOnly(
      validUntilFrom(startDay, details.validityValue, details.validityUnit),
    );
    await this.writeLines(account, plan, meta, {
      validUntilFrom: account.validUntil,
      validUntilTo: validUntil,
    });
    await this.db.abonementDetails.update({
      where: { accountId: account.id },
      data: { validFrom: TimeUtils.dateOnly(startDay) },
    });
    return this.save(account.id, state, plan, { validUntil });
  }

  /** FREEZE moving the last day by `days` (negative after an early end). */
  private async shiftValidity(
    account: LoyaltyAccountWithLocations,
    freeze: AbonementFreeze,
    days: number,
    meta: LoyaltyEntryMeta,
  ): Promise<LoyaltyAccountWithLocations> {
    if (!account.validUntil)
      throw new AppException(
        ErrorCode.ABONEMENT_NOT_STARTED,
        HttpStatus.CONFLICT,
      );
    const state = await this.state(account);
    const plan = planAbonementMark(state, LoyaltyEntryKind.FREEZE);
    const validUntil = TimeUtils.dateOnly(
      TimeUtils.addDaysStr(day(account.validUntil), days),
    );
    await this.writeLines(account, plan, meta, {
      freezeId: freeze.id,
      validUntilFrom: account.validUntil,
      validUntilTo: validUntil,
    });
    return this.save(account.id, state, plan, { validUntil });
  }

  /** Visits and money EXPIRE lines wrote off per counter since the last EXTEND, positive. */
  private async burntVisitsSinceLastExtend(
    accountId: string,
  ): Promise<AbonementBurntVisits[]> {
    const since = await this.journal.lastExtendAt(accountId);
    const lines = await this.db.loyaltyEntry.findMany({
      where: {
        accountId,
        kind: LoyaltyEntryKind.EXPIRE,
        ...(since ? { createdAt: { gt: since } } : {}),
      },
      select: { counterId: true, amount: true, value: true },
    });
    const byCounter = new Map<string, AbonementBurntVisits>();
    for (const line of lines) {
      if (!line.counterId) continue;
      const row = byCounter.get(line.counterId) ?? {
        counterId: line.counterId,
        visits: 0,
        value: new Prisma.Decimal(0),
      };
      row.visits -= line.amount.toNumber();
      row.value = row.value.minus(line.value ?? 0);
      byCounter.set(line.counterId, row);
    }
    return [...byCounter.values()];
  }

  /** Plan lines with their counter and money; `refundAmount` goes on the last line. */
  private writeLines(
    account: { id: string; issuedAt: Date | null },
    plan: AbonementLedgerPlan,
    meta: LoyaltyEntryMeta,
    extra: Partial<EntryLine> = {},
    refundAmount: Prisma.Decimal | null = null,
  ): Promise<void> {
    return this.journal.writeEntries(
      account,
      plan.entries.map((entry, index) => ({
        ...extra,
        ...entry,
        refundAmount: index === plan.entries.length - 1 ? refundAmount : null,
      })),
      meta,
    );
  }

  /** The account, the money left and every counter whose balance the plan changed. */
  private async save(
    accountId: string,
    before: AbonementLedgerState,
    plan: AbonementLedgerPlan,
    data: Prisma.LoyaltyAccountUncheckedUpdateInput,
  ): Promise<LoyaltyAccountWithLocations> {
    requireTransaction();
    const previous = new Map(
      before.counters.map((row) => [row.id, row.balance]),
    );
    for (const counter of plan.counters)
      if (previous.get(counter.id) !== counter.balance)
        await this.db.abonementCounter.update({
          where: { id: counter.id },
          data: { balance: counter.balance },
        });
    if (!before.value.equals(plan.value))
      await this.db.abonementDetails.update({
        where: { accountId },
        data: { valueLeft: plan.value },
      });
    return this.journal.saveState(accountId, plan, data);
  }
}
