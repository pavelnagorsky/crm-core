import { HttpStatus, Injectable } from '@nestjs/common';
import { AbonementFreeze, Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { CERTIFICATE_UNIQUE_ATTEMPTS } from '../constants/loyalty.constants.js';
import { LOYALTY_ACCOUNT_INCLUDE } from '../constants/loyalty-account.include.js';
import { AbonementCounterMode } from '../enums/abonement-counter-mode.enum.js';
import { AbonementStartMode } from '../enums/abonement-start-mode.enum.js';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';
import { LoyaltyAccountType } from '../enums/loyalty-account-type.enum.js';
import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';
import { ValidityUnit } from '../enums/validity-unit.enum.js';
import { CertificateRedeemed } from '../events/loyalty.events.js';
import { AbonementBurntVisits } from '../interfaces/abonement-burnt-visits.interface.js';
import { AbonementFreezeResult } from '../interfaces/abonement-freeze-result.interface.js';
import { AbonementLedgerPlan } from '../interfaces/abonement-ledger-plan.interface.js';
import { AbonementLedgerState } from '../interfaces/abonement-ledger-state.interface.js';
import { AbonementVisitInput } from '../interfaces/abonement-visit-input.interface.js';
import { AbonementVisitResult } from '../interfaces/abonement-visit-result.interface.js';
import { AbonementVisitReversalInput } from '../interfaces/abonement-visit-reversal-input.interface.js';
import { AbonementWriteOffInput } from '../interfaces/abonement-write-off-input.interface.js';
import { ChangeAccountClientInput } from '../interfaces/change-account-client-input.interface.js';
import { EndAbonementFreezeInput } from '../interfaces/end-abonement-freeze-input.interface.js';
import { ExtendAccountInput } from '../interfaces/extend-account-input.interface.js';
import { FreezeAbonementInput } from '../interfaces/freeze-abonement-input.interface.js';
import { IssueAbonementInput } from '../interfaces/issue-abonement-input.interface.js';
import { IssueCertificateInput } from '../interfaces/issue-certificate-input.interface.js';
import { EntryLine } from '../interfaces/ledger-entry-line.interface.js';
import { LedgerPlan } from '../interfaces/ledger-plan.interface.js';
import { LoyaltyAccountChange } from '../interfaces/loyalty-account-change.interface.js';
import { LoyaltyAccountWithLocations } from '../interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyEntryMeta } from '../interfaces/loyalty-entry-meta.interface.js';
import { RedeemCertificateInput } from '../interfaces/redeem-certificate-input.interface.js';
import { RedeemCertificateResult } from '../interfaces/redeem-certificate-result.interface.js';
import { RefundToCertificateInput } from '../interfaces/refund-to-certificate-input.interface.js';
import { ReverseRedeemInput } from '../interfaces/reverse-redeem-input.interface.js';
import { StartAbonementInput } from '../interfaces/start-abonement-input.interface.js';
import { VoidLoyaltyAccountInput } from '../interfaces/void-loyalty-account-input.interface.js';
import { VoidSaleAccountsInput } from '../interfaces/void-sale-accounts-input.interface.js';
import {
  assertCanFreeze,
  planFreezeEnd,
} from '../rules/abonement-freeze.rules.js';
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
  generateCertificateCode,
  generatePublicToken,
} from '../rules/certificate-code.rules.js';
import {
  certificateEntryDate,
  certificateExpiryDate,
  certificateToday,
  certificateValidUntil,
  isPastValidityAt,
  notBeforeLatestEntry,
  validUntilFrom,
} from '../rules/certificate-validity.rules.js';
import {
  clientLinkEntry,
  planClientLink,
  planCredit,
  planExpire,
  planExtend,
  planIssue,
  planRedeem,
  planVoid,
} from '../rules/loyalty-ledger.rules.js';

type Tx = Prisma.TransactionClient;
type ErrorCodeEntry = (typeof ErrorCode)[keyof typeof ErrorCode];

/** Kinds a sale void tolerates: the account was not touched. */
const UNTOUCHED_KINDS: Record<LoyaltyAccountType, LoyaltyEntryKind[]> = {
  [LoyaltyAccountType.CERTIFICATE]: [
    LoyaltyEntryKind.ISSUE,
    LoyaltyEntryKind.EXTEND,
  ],
  [LoyaltyAccountType.ABONEMENT]: [
    LoyaltyEntryKind.ISSUE,
    LoyaltyEntryKind.CLIENT_LINKED,
    LoyaltyEntryKind.START,
    LoyaltyEntryKind.EXTEND,
    LoyaltyEntryKind.FREEZE,
  ],
};

const ALREADY_USED: Record<LoyaltyAccountType, ErrorCodeEntry> = {
  [LoyaltyAccountType.CERTIFICATE]: ErrorCode.CERTIFICATE_ALREADY_USED,
  [LoyaltyAccountType.ABONEMENT]: ErrorCode.ABONEMENT_ALREADY_USED,
};

/** Day "YYYY-MM-DD" of a date column. */
const day = (date: Date): string => TimeUtils.dateOnlyStr(date);

/**
 * Owns LoyaltyAccount and LoyaltyEntry writes, and of an abonement its details, counters and
 * freezes (docs/loyalty-stage1-api.md, docs/loyalty-stage3-api.md). A certificate counts money,
 * an abonement counts visits and carries the money of each line in `value`; extension, client
 * change, void with refund and expiry run one code path for both. Every method runs inside the
 * caller's transaction and locks the accounts it changes (SELECT ... FOR UPDATE); a caller
 * changing several accounts calls `lockAccounts` with all of them first, so locks go in id order.
 * Methods for both types answer 404 CERTIFICATE_NOT_FOUND for a missing account: callers of
 * abonement operations find the abonement (404 ABONEMENT_NOT_FOUND) first.
 */
@Injectable()
export class LoyaltyLedgerService {
  constructor(
    private readonly brands: BrandService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  /** Locks the accounts in id order and reads them; missing ids are absent from the map. */
  async lockAccounts(
    tx: Tx,
    accountIds: readonly string[],
  ): Promise<Map<string, LoyaltyAccountWithLocations>> {
    const ids = await this.lockAccountRows(tx, accountIds);
    if (!ids.length) return new Map();
    const accounts = await tx.loyaltyAccount.findMany({
      where: { id: { in: ids } },
      include: LOYALTY_ACCOUNT_INCLUDE,
    });
    return new Map(accounts.map((account) => [account.id, account]));
  }

  /** Locks the accounts in id order (SELECT ... FOR UPDATE) without reading them; the sorted ids. */
  async lockAccountRows(
    tx: Tx,
    accountIds: readonly string[],
  ): Promise<string[]> {
    const ids = [...new Set(accountIds)].sort();
    if (!ids.length) return ids;
    await tx.$queryRaw`
      SELECT "id" FROM "LoyaltyAccount"
      WHERE "id" IN (${Prisma.join(ids)})
      ORDER BY "id"
      FOR UPDATE
    `;
    return ids;
  }

  // ─── Certificates ──────────────────────────────────────────────────────────

  /** A new ACTIVE certificate of a confirmed sale line, with its ISSUE line. */
  async issueCertificate(
    tx: Tx,
    input: IssueCertificateInput,
  ): Promise<LoyaltyAccountWithLocations> {
    const { terms } = input;
    const plan = planIssue(terms.amount);
    const serialNumber = await this.brands.nextCertificateNumber(
      tx,
      input.brandId,
    );
    const code = await this.unique(tx, generateCertificateCode, (value) => ({
      code: value,
    }));
    const publicToken = await this.unique(tx, generatePublicToken, (value) => ({
      publicToken: value,
    }));
    const validUntil = certificateValidUntil(
      input.issuedAt,
      input.timezone,
      terms.validityValue,
      terms.validityUnit,
    );
    const account = await tx.loyaltyAccount.create({
      data: {
        brandId: input.brandId,
        type: LoyaltyAccountType.CERTIFICATE,
        status: plan.status,
        templateId: terms.templateId,
        code,
        serialNumber,
        publicToken,
        name: terms.name,
        initialAmount: terms.amount,
        balance: plan.balance,
        currency: input.currency,
        validUntil: TimeUtils.dateOnly(validUntil),
        timezone: input.timezone,
        forServices: terms.forServices,
        forProducts: terms.forProducts,
        allLocations: terms.allLocations,
        terms: terms.terms,
        soldLocationId: input.soldLocationId,
        orderId: input.orderId,
        orderItemId: input.orderItemId,
        sellerStaffId: input.sellerStaffId,
        issuedAt: input.issuedAt,
        locations: terms.allLocations
          ? undefined
          : {
              createMany: {
                data: [...new Set(terms.locationIds)].map((locationId) => ({
                  locationId,
                })),
              },
            },
      },
      include: LOYALTY_ACCOUNT_INCLUDE,
    });
    await this.writeEntries(tx, account, plan.entries, {
      occurredAt: input.issuedAt,
      actor: input.actor,
      locationId: input.soldLocationId,
      orderId: input.orderId,
    });
    return account;
  }

  /**
   * REDEEM of a CERTIFICATE payment record. Defends the invariants (ACTIVE, amount within the
   * balance); validity by the payment day, location and scope are checked by the caller first.
   * Links a certificate without a client to the order client.
   */
  async redeem(
    tx: Tx,
    input: RedeemCertificateInput,
  ): Promise<RedeemCertificateResult> {
    const account = await this.lockOne(tx, input.accountId);
    const redeemed = planRedeem(account, input.amount);
    const lines: EntryLine[] = redeemed.entries.map((entry) => ({
      ...entry,
      clientId: input.clientId,
    }));
    let state: LedgerPlan = redeemed;
    const link = account.clientId === null && input.clientId !== null;
    if (link) {
      state = planClientLink(redeemed);
      lines.push(
        ...state.entries.map((entry) => ({
          ...entry,
          clientId: input.clientId,
        })),
      );
    }
    await this.writeEntries(tx, account, lines, {
      occurredAt: input.occurredAt,
      actor: input.actor,
      locationId: input.locationId,
      orderId: input.orderId,
      bookingId: input.bookingId,
      paymentId: input.paymentId,
    });
    const updated = await this.saveState(tx, account.id, state, {
      ...(link
        ? {
            clientId: input.clientId,
            clientLinkedAt: certificateEntryDate(account, input.occurredAt),
          }
        : {}),
    });
    // The client of the certificate learns that the payment spent it, unless the payment only
    // replaces one that spent the same amount of it.
    if (!input.replacedAmount?.equals(input.amount))
      await this.publisher.publish(tx, CertificateRedeemed, {
        locationId: input.locationId,
        actor: input.actor,
        subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: account.id },
        data: {
          accountId: account.id,
          amount: input.amount.toFixed(2),
          paymentOperationId: input.paymentOperationId,
        },
      });
    return { account: updated, linkedClient: link };
  }

  /**
   * REDEEM_REVERSAL of a voided CERTIFICATE payment record. On EXPIRED or VOIDED, or when it
   * falls after the last valid day, the amount is written off right after (see `planCredit`).
   * Removes the client link the payment, or a payment it replaced, made (see `keepClientLink`).
   */
  async reverseRedeem(
    tx: Tx,
    input: ReverseRedeemInput,
  ): Promise<LoyaltyAccountWithLocations> {
    const account = await this.lockOne(tx, input.accountId);
    const credited = planCredit(
      account,
      LoyaltyEntryKind.REDEEM_REVERSAL,
      input.amount,
      isPastValidityAt(
        account,
        certificateEntryDate(account, input.occurredAt),
      ),
    );
    const lines: EntryLine[] = [...credited.entries];
    const unlink =
      !input.keepClientLink &&
      (await this.linkMadeOnlyBy(tx, account, [
        input.paymentId,
        ...input.replacedPaymentIds,
      ]));
    if (unlink)
      lines.push({ ...clientLinkEntry(credited.balance), clientId: null });
    await this.writeEntries(tx, account, lines, {
      occurredAt: input.occurredAt,
      actor: input.actor,
      locationId: input.locationId,
      orderId: input.orderId,
      bookingId: input.bookingId,
      paymentId: input.paymentId,
      reason: input.reason,
    });
    return this.saveState(
      tx,
      account.id,
      credited,
      unlink ? { clientId: null, clientLinkedAt: null } : {},
    );
  }

  /**
   * REFUND of order money back to the certificate; written off at once on EXPIRED or VOIDED,
   * or when it falls after the last valid day.
   */
  async refund(
    tx: Tx,
    input: RefundToCertificateInput,
  ): Promise<LoyaltyAccountWithLocations> {
    const account = await this.lockOne(tx, input.accountId);
    const plan = planCredit(
      account,
      LoyaltyEntryKind.REFUND,
      input.amount,
      isPastValidityAt(
        account,
        certificateEntryDate(account, input.occurredAt),
      ),
    );
    await this.writeEntries(tx, account, plan.entries, {
      occurredAt: input.occurredAt,
      actor: input.actor,
      locationId: input.locationId,
      orderId: input.orderId,
      bookingId: input.bookingId,
      paymentId: input.paymentId,
      reason: input.reason,
    });
    return this.saveState(tx, account.id, plan, {});
  }

  // ─── Abonements ────────────────────────────────────────────────────────────

  /**
   * A new ACTIVE abonement of a confirmed sale line: the account with the next abonement serial
   * number, its details and counters, ISSUE (visits and price), CLIENT_LINKED of the owner and,
   * with ON_SALE, START on the sale day in the location zone. ON_FIRST_VISIT gets its start
   * deadline: the sale day + startWithinDays - 1.
   */
  async issueAbonement(
    tx: Tx,
    input: IssueAbonementInput,
  ): Promise<LoyaltyAccountWithLocations> {
    const { terms } = input;
    const visits = terms.counters.reduce(
      (sum, counter) => sum + counter.visits,
      0,
    );
    const plan = planAbonementIssue(terms.price, visits);
    const serialNumber = await this.brands.nextAbonementNumber(
      tx,
      input.brandId,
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
    const account = await tx.loyaltyAccount.create({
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
    await this.writeEntries(tx, account, lines, {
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
  async startAbonement(
    tx: Tx,
    input: StartAbonementInput,
  ): Promise<LoyaltyAccountChange> {
    const account = await this.lockAbonement(tx, input.accountId);
    const details = await this.details(tx, account.id);
    if (details.validFrom) return { account, changed: false };
    const state = await this.abonementState(tx, account.id, account);
    return {
      account: await this.writeStart(
        tx,
        account,
        state,
        details,
        input.startDay,
        {
          occurredAt: input.occurredAt,
          actor: input.actor,
        },
      ),
      changed: true,
    };
  }

  /**
   * VISIT of a booking item: -1 visit of the counter, the money of the item visit price (all
   * that is left on the last visit of the account). The first visit of an abonement that has
   * not started starts its term on the visit day (START in the same transaction).
   */
  async recordVisit(
    tx: Tx,
    input: AbonementVisitInput,
  ): Promise<AbonementVisitResult> {
    let account = await this.lockAbonement(tx, input.accountId);
    const state = await this.abonementState(tx, account.id, account);
    const plan = planAbonementVisit(state, input.counterId, input.visitPrice);
    const details = await this.details(tx, account.id);
    const meta: LoyaltyEntryMeta = {
      occurredAt: input.occurredAt,
      actor: input.actor,
      locationId: input.locationId,
      bookingId: input.bookingId,
    };
    const started = !details.validFrom;
    if (started)
      account = await this.writeStart(
        tx,
        account,
        state,
        details,
        certificateToday(input.occurredAt, account.timezone),
        meta,
      );
    await this.writeAbonementEntries(tx, account, plan, meta, {
      bookingItemId: input.bookingItemId,
    });
    return {
      account: await this.saveAbonement(tx, account.id, state, plan, {}),
      started,
    };
  }

  /**
   * VISIT_REVERSAL of a booking item: +1 visit with exactly the money its last VISIT took. On an
   * EXPIRED or VOIDED abonement, or after its last day, the visit burns right after (EXPIRE or
   * VOID). Nothing changes when the item has no visit written off (net of reversals).
   */
  async reverseVisit(
    tx: Tx,
    input: AbonementVisitReversalInput,
  ): Promise<LoyaltyAccountChange> {
    const account = await this.lockAbonement(tx, input.accountId);
    const lines = await tx.loyaltyEntry.findMany({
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
    const state = await this.abonementState(tx, account.id, account);
    const plan = planAbonementVisitReversal(
      state,
      visit.counterId,
      (visit.value ?? new Prisma.Decimal(0)).neg(),
      isPastValidityAt(account, input.occurredAt),
    );
    await this.writeAbonementEntries(
      tx,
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
      account: await this.saveAbonement(tx, account.id, state, plan, {}),
      changed: true,
    };
  }

  /**
   * WRITE_OFF by hand of `visits` of a counter (SHARED: its only counter; PER_SERVICE needs
   * counterId, 400). More than the free visits (balance - reserved) - 409
   * ABONEMENT_NOT_ENOUGH_VISITS `{ free }`.
   */
  async writeOff(
    tx: Tx,
    input: AbonementWriteOffInput,
  ): Promise<LoyaltyAccountWithLocations> {
    const account = await this.lockAbonement(tx, input.accountId);
    const state = await this.abonementState(tx, account.id, account);
    const details = await this.details(tx, account.id);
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
        { free: Math.max(0, free) },
      );
    const plan = planAbonementWriteOff(state, counterId, input.visits);
    await this.writeAbonementEntries(
      tx,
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
    return this.saveAbonement(tx, account.id, state, plan, {});
  }

  /**
   * The client was told the account ends on `validUntil`: the expiring notice of this last day
   * does not go again. The caller holds the account lock.
   */
  async markExpiringNotice(
    tx: Tx,
    accountId: string,
    validUntil: Date,
  ): Promise<void> {
    await tx.loyaltyAccount.update({
      where: { id: accountId },
      data: { expiringNoticeFor: validUntil },
    });
  }

  /** A manual write-off with this request key was already written to the abonement. */
  async writeOffDone(
    tx: Tx,
    accountId: string,
    idempotencyKey: string,
  ): Promise<boolean> {
    const entry = await tx.loyaltyEntry.findUnique({
      where: { accountId_idempotencyKey: { accountId, idempotencyKey } },
      select: { id: true },
    });
    return entry !== null;
  }

  /**
   * A freeze from `startDate` to `endDate` (days of the account zone): checks of
   * `assertCanFreeze`, the freeze row, FREEZE moving the last day later by its days.
   */
  async freeze(
    tx: Tx,
    input: FreezeAbonementInput,
  ): Promise<AbonementFreezeResult> {
    const account = await this.lockAbonement(tx, input.accountId);
    const details = await this.details(tx, account.id);
    const freezes = await tx.abonementFreeze.findMany({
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
      certificateToday(input.occurredAt, account.timezone),
    );
    const freeze = await tx.abonementFreeze.create({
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
    const updated = await this.shiftValidity(tx, account, freeze, days, {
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
    tx: Tx,
    input: EndAbonementFreezeInput,
  ): Promise<AbonementFreezeResult> {
    const account = await this.lockAbonement(tx, input.accountId);
    const current = await tx.abonementFreeze.findFirst({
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
    const freeze = await tx.abonementFreeze.update({
      where: { id: current.id },
      data: {
        endDate: TimeUtils.dateOnly(plan.endDate),
        days: plan.days,
        endedEarlyAt: new Date(),
      },
    });
    const updated = await this.shiftValidity(
      tx,
      account,
      freeze,
      plan.shiftDays,
      { occurredAt: input.occurredAt, actor: input.actor },
    );
    return { account: updated, freeze, changed: true };
  }

  // ─── Both types ────────────────────────────────────────────────────────────

  /**
   * Voids every certificate and abonement of a sale being voided. Each must be untouched:
   * ACTIVE, full balance and only the lines of `UNTOUCHED_KINDS`; otherwise 409
   * CERTIFICATE_ALREADY_USED (certificates first) or ABONEMENT_ALREADY_USED with
   * `{ accountIds }` and nothing changes. Returns the voided accounts.
   */
  async voidForSale(
    tx: Tx,
    input: VoidSaleAccountsInput,
  ): Promise<LoyaltyAccountWithLocations[]> {
    const ids = (
      await tx.loyaltyAccount.findMany({
        where: { orderId: input.orderId },
        select: { id: true },
      })
    ).map((row) => row.id);
    if (!ids.length) return [];
    const accounts = await this.lockAccounts(tx, ids);
    const entries = await tx.loyaltyEntry.findMany({
      where: { accountId: { in: ids } },
      select: { accountId: true, kind: true },
    });
    const touched = new Set<string>();
    for (const entry of entries) {
      const account = accounts.get(entry.accountId);
      if (account && !UNTOUCHED_KINDS[account.type].includes(entry.kind))
        touched.add(account.id);
    }
    for (const account of accounts.values())
      if (
        account.status !== LoyaltyAccountStatus.ACTIVE ||
        !account.balance.eq(account.initialAmount)
      )
        touched.add(account.id);
    for (const type of [
      LoyaltyAccountType.CERTIFICATE,
      LoyaltyAccountType.ABONEMENT,
    ]) {
      const used = [...touched].filter((id) => accounts.get(id)?.type === type);
      if (used.length)
        throw new AppException(ALREADY_USED[type], HttpStatus.CONFLICT, {
          accountIds: used.sort(),
        });
    }
    const voided: LoyaltyAccountWithLocations[] = [];
    for (const account of accounts.values()) {
      const result = await this.writeVoid(
        tx,
        account,
        {
          occurredAt: input.occurredAt,
          actor: input.actor,
          locationId: account.soldLocationId,
          orderId: input.orderId,
          reason: input.reason,
        },
        null,
      );
      if (result) voided.push(result);
    }
    return voided;
  }

  /**
   * Manual void (certificate) or «Вернуть» (abonement): VOID of the whole balance (an abonement:
   * per counter, the money left on the last line), the refund amount on the last line. The
   * lines are dated `input.occurredAt` (the refund date), not before the latest line of the
   * journal. An already VOIDED account stays as is.
   */
  async voidAccount(
    tx: Tx,
    input: VoidLoyaltyAccountInput,
  ): Promise<LoyaltyAccountChange> {
    const account = await this.lockOne(tx, input.accountId);
    const latest = await tx.loyaltyEntry.aggregate({
      where: { accountId: account.id },
      _max: { occurredAt: true },
    });
    const voided = await this.writeVoid(
      tx,
      account,
      {
        occurredAt: notBeforeLatestEntry(
          input.occurredAt,
          latest._max.occurredAt,
        ),
        actor: input.actor,
        locationId: input.locationId,
        reason: input.reason,
      },
      input.refundAmount,
    );
    return voided
      ? { account: voided, changed: true }
      : { account, changed: false };
  }

  /**
   * Expiry of an ACTIVE account: EXPIRE of the balance (EXPIRED), or USED without a line when
   * the balance is 0. An abonement burns per counter only its visits not held by bookings
   * (`reserved` by counter id) and stays ACTIVE while any are held. Nothing changes for other
   * statuses. The lines are dated `meta.occurredAt` or the latest line of the journal,
   * whichever is later (`certificateExpiryDate`).
   */
  async expire(
    tx: Tx,
    accountId: string,
    meta: LoyaltyEntryMeta,
    reserved: ReadonlyMap<string, number> = new Map(),
  ): Promise<LoyaltyAccountChange> {
    const account = await this.lockOne(tx, accountId);
    const latest = await tx.loyaltyEntry.aggregate({
      where: { accountId },
      _max: { occurredAt: true },
    });
    const dated: LoyaltyEntryMeta = {
      ...meta,
      occurredAt: certificateExpiryDate(
        meta.occurredAt,
        latest._max.occurredAt,
      ),
    };
    if (account.type === LoyaltyAccountType.ABONEMENT) {
      const state = await this.abonementState(tx, account.id, account);
      const plan = planAbonementExpire(state, reserved);
      if (!plan) return { account, changed: false };
      await this.writeAbonementEntries(tx, account, plan, dated);
      return {
        account: await this.saveAbonement(tx, account.id, state, plan, {}),
        changed: true,
      };
    }
    const plan = planExpire(account);
    if (!plan) return { account, changed: false };
    await this.writeEntries(tx, account, plan.entries, dated);
    return {
      account: await this.saveState(tx, account.id, plan, {}),
      changed: true,
    };
  }

  /**
   * Moves the last valid day later. An EXPIRED account gets back what burnt since its last
   * extension (its EXPIRE lines after the last EXTEND; an abonement per counter, with their
   * money) and becomes ACTIVE. Not on VOIDED; the new day must be later than the current one
   * (400 CERTIFICATE_EXTEND_NOT_LATER); an abonement whose term has not started - 409
   * ABONEMENT_NOT_STARTED.
   */
  async extend(
    tx: Tx,
    input: ExtendAccountInput,
  ): Promise<LoyaltyAccountWithLocations> {
    const account = await this.lockOne(tx, input.accountId);
    if (!account.validUntil)
      throw new AppException(
        ErrorCode.ABONEMENT_NOT_STARTED,
        HttpStatus.CONFLICT,
      );
    const validUntil = TimeUtils.dateOnly(input.validUntil);
    if (validUntil <= account.validUntil)
      throw new AppException(
        ErrorCode.CERTIFICATE_EXTEND_NOT_LATER,
        HttpStatus.BAD_REQUEST,
      );
    const meta: LoyaltyEntryMeta = {
      occurredAt: input.occurredAt,
      actor: input.actor,
      reason: input.reason,
    };
    const shift = {
      validUntilFrom: account.validUntil,
      validUntilTo: validUntil,
    };
    if (account.type === LoyaltyAccountType.ABONEMENT) {
      const state = await this.abonementState(tx, account.id, account);
      const burnt =
        account.status === LoyaltyAccountStatus.EXPIRED
          ? await this.burntVisitsSinceLastExtend(tx, account.id)
          : [];
      const plan = planAbonementExtend(state, burnt);
      await this.writeAbonementEntries(tx, account, plan, meta, shift);
      return this.saveAbonement(tx, account.id, state, plan, { validUntil });
    }
    const burnt =
      account.status === LoyaltyAccountStatus.EXPIRED
        ? await this.burntSinceLastExtend(tx, account.id)
        : new Prisma.Decimal(0);
    const plan = planExtend(account, burnt);
    await this.writeEntries(
      tx,
      account,
      plan.entries.map((entry) => ({ ...entry, ...shift })),
      meta,
    );
    return this.saveState(tx, account.id, plan, { validUntil });
  }

  /**
   * Manual client change with a CLIENT_LINKED line and the reason. A certificate: link or unlink,
   * not on VOIDED (409 CERTIFICATE_VOIDED). An abonement: transfer to another client, only
   * ACTIVE (409 ABONEMENT_CLOSED), never unlinked (400). The same client changes nothing.
   */
  async changeClient(
    tx: Tx,
    input: ChangeAccountClientInput,
  ): Promise<LoyaltyAccountChange> {
    const account = await this.lockOne(tx, input.accountId);
    const meta: LoyaltyEntryMeta = {
      occurredAt: input.occurredAt,
      actor: input.actor,
      reason: input.reason,
    };
    if (account.type === LoyaltyAccountType.ABONEMENT) {
      if (!input.clientId)
        throw new AppException(
          ErrorCode.VALIDATION_ERROR,
          HttpStatus.BAD_REQUEST,
          [{ field: 'clientId', error: 'an abonement always has its client' }],
        );
      const state = await this.abonementState(tx, account.id, account);
      const plan = planAbonementMark(state, LoyaltyEntryKind.CLIENT_LINKED);
      if (account.clientId === input.clientId)
        return { account, changed: false };
      await this.writeAbonementEntries(tx, account, plan, meta, {
        clientId: input.clientId,
      });
      return {
        account: await this.saveAbonement(tx, account.id, state, plan, {
          clientId: input.clientId,
          clientLinkedAt: new Date(),
        }),
        changed: true,
      };
    }
    const plan = planClientLink(account);
    if (account.clientId === input.clientId) return { account, changed: false };
    await this.writeEntries(
      tx,
      account,
      plan.entries.map((entry) => ({ ...entry, clientId: input.clientId })),
      meta,
    );
    return {
      account: await this.saveState(tx, account.id, plan, {
        clientId: input.clientId,
        clientLinkedAt: input.clientId ? new Date() : null,
      }),
      changed: true,
    };
  }

  // ─── Internals ─────────────────────────────────────────────────────────────

  private async lockOne(
    tx: Tx,
    accountId: string,
  ): Promise<LoyaltyAccountWithLocations> {
    const account = (await this.lockAccounts(tx, [accountId])).get(accountId);
    if (!account)
      throw new AppException(
        ErrorCode.CERTIFICATE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
        { accountId },
      );
    return account;
  }

  private async lockAbonement(
    tx: Tx,
    accountId: string,
  ): Promise<LoyaltyAccountWithLocations> {
    const account = (await this.lockAccounts(tx, [accountId])).get(accountId);
    if (!account || account.type !== LoyaltyAccountType.ABONEMENT)
      throw new AppException(
        ErrorCode.ABONEMENT_NOT_FOUND,
        HttpStatus.NOT_FOUND,
        {
          accountId,
        },
      );
    return account;
  }

  private async details(tx: Tx, accountId: string) {
    const details = await tx.abonementDetails.findUnique({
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

  /** Counters and the money left (sum of `value`) of a locked abonement. */
  private async abonementState(
    tx: Tx,
    accountId: string,
    account: { status: LoyaltyAccountStatus; balance: Prisma.Decimal },
  ): Promise<AbonementLedgerState> {
    const counters = await tx.abonementCounter.findMany({
      where: { accountId },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, balance: true, visitPrice: true },
    });
    const value = await tx.loyaltyEntry.aggregate({
      where: { accountId },
      _sum: { value: true },
    });
    return {
      status: account.status,
      balance: account.balance,
      value: value._sum.value ?? new Prisma.Decimal(0),
      counters,
    };
  }

  /** START on `startDay`: validFrom, validUntil from the term snapshot, the START line. */
  private async writeStart(
    tx: Tx,
    account: LoyaltyAccountWithLocations,
    state: AbonementLedgerState,
    details: { validityValue: number; validityUnit: ValidityUnit },
    startDay: string,
    meta: LoyaltyEntryMeta,
  ): Promise<LoyaltyAccountWithLocations> {
    const plan = planAbonementMark(state, LoyaltyEntryKind.START);
    const validUntil = TimeUtils.dateOnly(
      validUntilFrom(startDay, details.validityValue, details.validityUnit),
    );
    await this.writeAbonementEntries(tx, account, plan, meta, {
      validUntilFrom: account.validUntil,
      validUntilTo: validUntil,
    });
    await tx.abonementDetails.update({
      where: { accountId: account.id },
      data: { validFrom: TimeUtils.dateOnly(startDay) },
    });
    return this.saveAbonement(tx, account.id, state, plan, { validUntil });
  }

  /** FREEZE moving the last day by `days` (negative after an early end). */
  private async shiftValidity(
    tx: Tx,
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
    const state = await this.abonementState(tx, account.id, account);
    const plan = planAbonementMark(state, LoyaltyEntryKind.FREEZE);
    const validUntil = TimeUtils.dateOnly(
      TimeUtils.addDaysStr(day(account.validUntil), days),
    );
    await this.writeAbonementEntries(tx, account, plan, meta, {
      freezeId: freeze.id,
      validUntilFrom: account.validUntil,
      validUntilTo: validUntil,
    });
    return this.saveAbonement(tx, account.id, state, plan, { validUntil });
  }

  /** VOID lines of either type with the refund on the last one; null when already VOIDED. */
  private async writeVoid(
    tx: Tx,
    account: LoyaltyAccountWithLocations,
    meta: LoyaltyEntryMeta,
    refundAmount: Prisma.Decimal | null,
  ): Promise<LoyaltyAccountWithLocations | null> {
    const closing = { voidedAt: new Date(), voidReason: meta.reason ?? null };
    if (account.type === LoyaltyAccountType.ABONEMENT) {
      const state = await this.abonementState(tx, account.id, account);
      const plan = planAbonementVoid(state);
      if (!plan) return null;
      await this.writeAbonementEntries(
        tx,
        account,
        plan,
        meta,
        {},
        refundAmount,
      );
      return this.saveAbonement(tx, account.id, state, plan, closing);
    }
    const plan = planVoid(account);
    if (!plan) return null;
    await this.writeEntries(
      tx,
      account,
      plan.entries.map((entry, index) => ({
        ...entry,
        refundAmount: index === plan.entries.length - 1 ? refundAmount : null,
      })),
      meta,
    );
    return this.saveState(tx, account.id, plan, closing);
  }

  /**
   * The current client link was made by this payment and still holds only through it: the
   * latest CLIENT_LINKED line names the client and one of `paymentIds` (the voided record or
   * a record it replaced: a replacement keeping the certificate moves no link line), and no
   * other REDEEM of the client with this account is still active (not followed by its
   * REDEEM_REVERSAL). A manual link after it names no payment and keeps the link.
   */
  private async linkMadeOnlyBy(
    tx: Tx,
    account: LoyaltyAccountWithLocations,
    paymentIds: readonly string[],
  ): Promise<boolean> {
    if (!account.clientId) return false;
    const lastLink = await tx.loyaltyEntry.findFirst({
      where: { accountId: account.id, kind: LoyaltyEntryKind.CLIENT_LINKED },
      orderBy: { createdAt: 'desc' },
      select: { paymentId: true, clientId: true },
    });
    if (
      !lastLink?.paymentId ||
      !paymentIds.includes(lastLink.paymentId) ||
      lastLink.clientId !== account.clientId
    )
      return false;
    const [redeems, reversals] = await Promise.all([
      tx.loyaltyEntry.findMany({
        where: {
          accountId: account.id,
          kind: LoyaltyEntryKind.REDEEM,
          clientId: account.clientId,
          paymentId: { notIn: [...paymentIds] },
        },
        select: { paymentId: true },
      }),
      tx.loyaltyEntry.findMany({
        where: {
          accountId: account.id,
          kind: LoyaltyEntryKind.REDEEM_REVERSAL,
        },
        select: { paymentId: true },
      }),
    ]);
    const reversed = new Set(reversals.map((row) => row.paymentId));
    return redeems.every((row) => reversed.has(row.paymentId));
  }

  /** The createdAt of the last EXTEND line, or null. */
  private async lastExtendAt(tx: Tx, accountId: string): Promise<Date | null> {
    const lastExtend = await tx.loyaltyEntry.findFirst({
      where: { accountId, kind: LoyaltyEntryKind.EXTEND },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    return lastExtend?.createdAt ?? null;
  }

  /** What EXPIRE lines wrote off since the last EXTEND, positive. */
  private async burntSinceLastExtend(
    tx: Tx,
    accountId: string,
  ): Promise<Prisma.Decimal> {
    const since = await this.lastExtendAt(tx, accountId);
    const burnt = await tx.loyaltyEntry.aggregate({
      where: {
        accountId,
        kind: LoyaltyEntryKind.EXPIRE,
        ...(since ? { createdAt: { gt: since } } : {}),
      },
      _sum: { amount: true },
    });
    return (burnt._sum.amount ?? new Prisma.Decimal(0)).neg();
  }

  /** Visits and money EXPIRE lines wrote off per counter since the last EXTEND, positive. */
  private async burntVisitsSinceLastExtend(
    tx: Tx,
    accountId: string,
  ): Promise<AbonementBurntVisits[]> {
    const since = await this.lastExtendAt(tx, accountId);
    const lines = await tx.loyaltyEntry.findMany({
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

  /** Abonement plan lines with their counter and money; `refundAmount` goes on the last line. */
  private writeAbonementEntries(
    tx: Tx,
    account: { id: string; issuedAt: Date },
    plan: AbonementLedgerPlan,
    meta: LoyaltyEntryMeta,
    extra: Partial<EntryLine> = {},
    refundAmount: Prisma.Decimal | null = null,
  ): Promise<void> {
    return this.writeEntries(
      tx,
      account,
      plan.entries.map((entry, index) => ({
        ...extra,
        ...entry,
        refundAmount: index === plan.entries.length - 1 ? refundAmount : null,
      })),
      meta,
    );
  }

  /**
   * Appends lines in order. createdAt is set here, strictly after the last line of the
   * account, so the journal order is exact even within one transaction (now() is the
   * transaction start in Postgres). occurredAt is never before the ISSUE of the account
   * (`certificateEntryDate`): no line lands in a period before the account existed.
   */
  private async writeEntries(
    tx: Tx,
    account: { id: string; issuedAt: Date },
    lines: readonly EntryLine[],
    meta: LoyaltyEntryMeta,
  ): Promise<void> {
    if (!lines.length) return;
    const accountId = account.id;
    const occurredAt = certificateEntryDate(account, meta.occurredAt);
    const last = await tx.loyaltyEntry.findFirst({
      where: { accountId },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    const start = Math.max(Date.now(), (last?.createdAt.getTime() ?? 0) + 1);
    await tx.loyaltyEntry.createMany({
      data: lines.map((entry, index) => ({
        accountId,
        kind: entry.kind,
        amount: entry.amount,
        balanceAfter: entry.balanceAfter,
        locationId: meta.locationId ?? null,
        orderId: meta.orderId ?? null,
        bookingId: meta.bookingId ?? null,
        paymentId:
          entry.paymentId !== undefined
            ? entry.paymentId
            : (meta.paymentId ?? null),
        clientId: entry.clientId ?? null,
        validUntilFrom: entry.validUntilFrom ?? null,
        validUntilTo: entry.validUntilTo ?? null,
        refundAmount: entry.refundAmount ?? null,
        counterId: entry.counterId ?? null,
        value: entry.value ?? null,
        bookingItemId: entry.bookingItemId ?? null,
        freezeId: entry.freezeId ?? null,
        idempotencyKey: entry.idempotencyKey ?? null,
        reason: meta.reason ?? null,
        occurredAt,
        createdById: meta.actor.id ?? null,
        createdByName: meta.actor.name,
        createdAt: new Date(start + index),
      })),
    });
  }

  private saveState(
    tx: Tx,
    accountId: string,
    state: LedgerPlan,
    data: Prisma.LoyaltyAccountUncheckedUpdateInput,
  ): Promise<LoyaltyAccountWithLocations> {
    return tx.loyaltyAccount.update({
      where: { id: accountId },
      data: { ...data, balance: state.balance, status: state.status },
      include: LOYALTY_ACCOUNT_INCLUDE,
    });
  }

  /** The account and every counter whose balance the plan changed. */
  private async saveAbonement(
    tx: Tx,
    accountId: string,
    before: AbonementLedgerState,
    plan: AbonementLedgerPlan,
    data: Prisma.LoyaltyAccountUncheckedUpdateInput,
  ): Promise<LoyaltyAccountWithLocations> {
    const previous = new Map(
      before.counters.map((row) => [row.id, row.balance]),
    );
    for (const counter of plan.counters)
      if (previous.get(counter.id) !== counter.balance)
        await tx.abonementCounter.update({
          where: { id: counter.id },
          data: { balance: counter.balance },
        });
    return this.saveState(tx, accountId, plan, data);
  }

  /** A random value not taken yet; the unique index stays the final guard. */
  private async unique(
    tx: Tx,
    generate: () => string,
    where: (value: string) => Prisma.LoyaltyAccountWhereUniqueInput,
  ): Promise<string> {
    for (let attempt = 0; attempt < CERTIFICATE_UNIQUE_ATTEMPTS; attempt++) {
      const value = generate();
      const taken = await tx.loyaltyAccount.findUnique({
        where: where(value),
        select: { id: true },
      });
      if (!taken) return value;
    }
    throw new Error('No free certificate code or token');
  }
}
