import { certificateColumns } from '../../loyalty/rules/certificate-columns.rules.js';
import { ForbiddenException, HttpStatus, Injectable } from '@nestjs/common';
import { Payment, Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyAccountType } from '../../loyalty/enums/loyalty-account-type.enum.js';
import { LoyaltyLedgerFacade } from '../../loyalty/loyalty-ledger.facade.js';
import { formatCertificateCode } from '../../loyalty/rules/certificate-code.rules.js';
import {
  PAYMENT_REPLACEMENT_VOID_REASON,
  PAYMENT_UNDO_VOID_REASON,
} from '../constants/payment.constants.js';
import { PaymentChangeKind } from '../enums/payment-change-kind.enum.js';
import { PaymentMethod } from '../enums/payment-method.enum.js';
import { PaymentType } from '../enums/payment-type.enum.js';
import { CertificateEligibleBase } from '../interfaces/certificate-eligible-base.interface.js';
import { CertificatePart } from '../interfaces/certificate-part.interface.js';
import { NewPaymentOperation } from '../interfaces/new-payment-operation.interface.js';
import { PaymentChange } from '../interfaces/payment-change.interface.js';
import { PaymentCommand } from '../interfaces/payment-command.interface.js';
import { PaymentOperationWithPayments } from '../interfaces/payment-operation-with-payments.interface.js';
import { PaymentRecordContext } from '../interfaces/payment-record-context.interface.js';
import { PaymentPart } from '../interfaces/payment-part.interface.js';
import { RefundCommand } from '../interfaces/refund-command.interface.js';
import { UndoPaymentCommand } from '../interfaces/undo-payment-command.interface.js';
import { VoidPaymentCommand } from '../interfaces/void-payment-command.interface.js';
import { assertCertificateScope } from '../rules/certificate-scope.rules.js';
import {
  assertExpectedAmount,
  assertNoPaymentExpected,
} from '../rules/payment-expectations.rules.js';
import { recordedPaymentDate } from '../rules/payment-occurred-at.rules.js';
import { replacedCertificateAmount } from '../rules/payment-replaced-certificate.rules.js';
import {
  planPaymentParts,
  requiredPaymentAmount,
} from '../rules/payment-parts.rules.js';
import {
  activePaymentOperationId,
  assertRefundWithinLimit,
  paymentTotals,
} from '../rules/payment-state.rules.js';
import { refundSplit } from '../rules/refund-split.rules.js';
import { assertPaymentUndoable } from '../rules/payment-undo.rules.js';
import {
  assertPaymentVoidWithoutRefunds,
  assertVoidNotCertificateRefund,
  assertVoidNotLinkedToReturn,
  isOperationVoided,
} from '../rules/payment-void.rules.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { ACCOUNT_TYPE_BY_METHOD } from '../constants/payment-account-methods.constants.js';

type Accounts = Map<string, LoyaltyAccountWithLocations>;
/** The account a CERTIFICATE payment record moves: payments call the ledger by account type. */
const CERTIFICATE = LoyaltyAccountType.CERTIFICATE;

/** The loyalty account type of a record paid from an account; null for cash and card. */
function accountTypeOf(record: Pick<Payment, 'method' | 'accountId'>): LoyaltyAccountType | null {
  return record.accountId ? (ACCOUNT_TYPE_BY_METHOD[record.method] ?? null) : null;
}

const operationInclude = {
  payments: { orderBy: [{ method: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.PaymentOperationInclude;

/** 409 PAYMENT_IDEMPOTENCY_CONFLICT with the operation that already holds the key. */
function idempotencyConflict(operationId: string): AppException {
  return new AppException(
    ErrorCode.PAYMENT_IDEMPOTENCY_CONFLICT,
    HttpStatus.CONFLICT,
    { operationId },
  );
}

/** Loyalty accounts (certificates, bonuses) of the records among `records`. */
function recordAccountIds(
  records: readonly Pick<Payment, 'method' | 'accountId'>[],
): string[] {
  return records.flatMap((record) =>
    accountTypeOf(record) ? [record.accountId!] : [],
  );
}

/**
 * Writes the money journal. Every write runs in the caller's transaction, and the caller
 * holds the order lock, so the amounts read here cannot change before commit. Records paid from
 * a loyalty account (certificates, bonuses: one «account payment» mechanism,
 * docs/loyalty-stage2-api.md, section 6) move its balance through the loyalty ledger in the same
 * transaction; their accounts are locked after the order, all at once in id order.
 */
@Injectable()
export class PaymentLedgerService {
  constructor(private readonly loyalty: LoyaltyLedgerFacade) {}

  /** First lock of a keyed payment action, taken before any read. */
  async lockKey(
    tx: Prisma.TransactionClient,
    locationId: string,
    idempotencyKey: string,
  ): Promise<void> {
    await AdvisoryLock.xact(tx, 'payment-operation', locationId, idempotencyKey);
  }

  /**
   * The operation a retry already created, or null for a new key. The same key with another
   * request: 409 PAYMENT_IDEMPOTENCY_CONFLICT with `{ operationId }`.
   */
  async findReplay(
    tx: Prisma.TransactionClient,
    locationId: string,
    idempotencyKey: string,
    requestHash: string,
  ): Promise<PaymentOperationWithPayments | null> {
    const existing = await tx.paymentOperation.findUnique({
      where: { locationId_idempotencyKey: { locationId, idempotencyKey } },
      include: operationInclude,
    });
    if (existing && existing.requestHash !== requestHash)
      throw idempotencyConflict(existing.id);
    return existing;
  }

  /**
   * For a payment of something created in the same request (a new booking): any earlier
   * operation with the key is a different request. 409 PAYMENT_IDEMPOTENCY_CONFLICT.
   */
  async assertKeyUnused(
    tx: Prisma.TransactionClient,
    locationId: string,
    idempotencyKey: string,
  ): Promise<void> {
    const existing = await tx.paymentOperation.findUnique({
      where: { locationId_idempotencyKey: { locationId, idempotencyKey } },
      select: { id: true },
    });
    if (existing) throw idempotencyConflict(existing.id);
  }

  /**
   * Records the payment of an order, replacing the active one. Checks in order: a payment that
   * expected none (409 PAYMENT_ALREADY_RECORDED), the right to replace, something due, the
   * shown amount (409 PAYMENT_AMOUNT_MISMATCH), the parts and the remainder. Then, under the
   * locks of the accounts, the replaced payment is voided (its certificates and bonuses get
   * their amounts back), every certificate of the new one is checked
   * (docs/loyalty-stage1-api.md, «Проверки каждого сертификата») and then the bonuses
   * (docs/loyalty-stage2-api.md, section 6: program, client, balance, limit) before the REDEEM
   * of each.
   */
  async record(
    tx: Prisma.TransactionClient,
    command: PaymentCommand,
    context: PaymentRecordContext,
  ): Promise<PaymentChange> {
    const { request } = command;
    const active = await this.activeRecords(tx, command.orderId);
    const previousId = activePaymentOperationId(active);
    assertNoPaymentExpected(request, previousId);
    if (previousId && !command.canReplace)
      throw new ForbiddenException(
        'Changing a recorded payment requires order:write',
      );
    const requiredAmount = requiredPaymentAmount(
      command.amountDue,
      paymentTotals(active),
    );
    assertExpectedAmount(request, requiredAmount, command.amountDue);
    const plan = planPaymentParts(request, requiredAmount, command.amountDue);
    const replaced = active.filter(
      (record) => record.operationId === previousId,
    );
    const bonusAccountId =
      plan.bonus && command.clientId
        ? await this.loyalty.bonusAccountId(tx, context.brandId, command.clientId)
        : null;
    const accounts = await this.loyalty.lockAccounts(tx, [
      ...plan.certificates.map((part) => part.accountId),
      ...(bonusAccountId ? [bonusAccountId] : []),
      ...recordAccountIds(replaced),
    ]);
    const occurredAt = recordedPaymentDate(
      request.occurredAt,
      replaced[0]?.occurredAt,
      command.defaultOccurredAt,
    );
    const previous = previousId
      ? await this.voidReplaced(
          tx,
          previousId,
          command,
          plan.certificates,
          accounts,
        )
      : null;
    const at = { brandId: context.brandId, locationId: command.locationId, occurredAt };
    this.assertCertificatesCanPay(plan.certificates, accounts, at, command.eligibleBase);
    const bonus = plan.bonus
      ? {
          terms: await this.loyalty.bonusPaymentTerms(tx, context.brandId),
          clientId: command.clientId,
          base: command.eligibleBase,
        }
      : undefined;
    if (plan.bonus)
      this.loyalty.assertCanRedeem(
        LoyaltyAccountType.BONUS,
        (bonusAccountId && accounts.get(bonusAccountId)) || null,
        { ...at, amount: plan.bonus, bonus },
      );
    const operation = await this.createOperation(tx, {
      ...command,
      type: PaymentType.PAYMENT,
      parts: [
        ...plan.certificates.map((part) => ({
          method: PaymentMethod.CERTIFICATE,
          amount: part.amount,
          accountId: part.accountId,
        })),
        ...(plan.bonus && bonusAccountId
          ? [
              {
                method: PaymentMethod.BONUS,
                amount: plan.bonus,
                accountId: bonusAccountId,
                // The check above passed, so the program is on and has terms.
                bonusSpendScope: bonus?.terms?.spendScope ?? null,
              },
            ]
          : []),
        ...plan.money,
      ],
      occurredAt,
      replacesOperationId: previous?.id ?? null,
      orderReturnId: null,
      reason: null,
    });
    for (const record of operation.payments) {
      const type = accountTypeOf(record);
      if (type)
        await this.loyalty.redeem(tx, type, {
          accountId: record.accountId!,
          brandId: context.brandId,
          amount: record.amount,
          paymentId: record.id,
          paymentOperationId: operation.id,
          replacedAmount: replacedCertificateAmount(
            previous?.payments ?? [],
            record.accountId!,
          ),
          orderId: command.orderId,
          bookingId: command.bookingId,
          locationId: command.locationId,
          occurredAt,
          clientId: command.clientId,
          actor: command.actor,
          bonus,
        });
    }
    return this.change(
      previous ? PaymentChangeKind.REPLACED : PaymentChangeKind.RECORDED,
      command,
      operation,
      {
        previous,
        amountDue: command.amountDue,
        reason: null,
        certificateCodes: this.codes(accounts),
      },
    );
  }

  /**
   * Gives marked payments back (the refund of the payments section): a new movement, the days
   * of earlier payments stay as they were. The method is derived from how the order was paid
   * (`refundSplit`): certificates get their part back (REFUND line of each), then bonuses (whole),
   * then card, then cash. At most what the marks brought in net of their refunds (409 PAYMENT_REFUND_EXCEEDS_PAID).
   */
  async refund(
    tx: Prisma.TransactionClient,
    command: RefundCommand,
  ): Promise<PaymentChange> {
    const active = await this.activeRecords(tx, command.orderId);
    const split = refundSplit(active, command.amount);
    assertRefundWithinLimit(command.amount, split.refundable);
    return this.writeRefund(tx, command, split.parts);
  }

  /**
   * The journal side of a refund the domain caps (a product return, a certificate void, an
   * abonement refund). Every sale is paid and marks are optional: the part the marks cover goes
   * back the way `refund` does, the rest (`RefundSplit.unmarked`) is a refund with no record,
   * as the unmarked payment had none. Null when no mark covers any of it.
   */
  async refundMarked(
    tx: Prisma.TransactionClient,
    command: RefundCommand,
  ): Promise<PaymentChange | null> {
    const active = await this.activeRecords(tx, command.orderId);
    const split = refundSplit(active, command.amount);
    if (split.parts.length === 0) return null;
    return this.writeRefund(tx, command, split.parts);
  }

  private async writeRefund(
    tx: Prisma.TransactionClient,
    command: RefundCommand,
    parts: PaymentPart[],
  ): Promise<PaymentChange> {
    const accounts = await this.loyalty.lockAccounts(
      tx,
      parts.flatMap((part) => (part.accountId ? [part.accountId] : [])),
    );
    const operation = await this.createOperation(tx, {
      ...command,
      type: PaymentType.REFUND,
      parts,
      replacesOperationId: null,
    });
    for (const record of operation.payments) {
      const type = accountTypeOf(record);
      if (!type) continue;
      await this.loyalty.refund(tx, type, {
        accountId: record.accountId!,
        amount: record.amount,
        paymentId: record.id,
        orderId: command.orderId,
        bookingId: command.bookingId,
        locationId: command.locationId,
        occurredAt: command.occurredAt,
        reason: command.reason,
        actor: command.actor,
      });
    }
    return this.change(PaymentChangeKind.REFUNDED, command, operation, {
      previous: null,
      amountDue: null,
      reason: command.reason,
      certificateCodes: this.codes(accounts),
    });
  }

  /**
   * Voids the active records of one operation: a correction of a mistaken record.
   * Null when nothing is active any more, so a retry is a no-op.
   */
  async void(
    tx: Prisma.TransactionClient,
    command: VoidPaymentCommand,
    currency: string,
  ): Promise<PaymentChange | null> {
    const operation = await this.findOperationOrThrow(tx, command);
    assertVoidNotLinkedToReturn(operation);
    if (isOperationVoided(operation)) return null;
    assertVoidNotCertificateRefund(operation);
    if (operation.type === PaymentType.PAYMENT)
      assertPaymentVoidWithoutRefunds(
        await this.hasActiveRefunds(tx, command.orderId),
      );
    return this.voidOperation(tx, operation, command, currency);
  }

  /**
   * Voids a first payment its author has just recorded (rules in `assertPaymentUndoable`).
   * Null when it is voided already (undone or replaced), so a retry is a no-op.
   * 404 PAYMENT_OPERATION_NOT_FOUND for an operation of another order.
   */
  async undo(
    tx: Prisma.TransactionClient,
    command: UndoPaymentCommand,
    currency: string,
  ): Promise<PaymentChange | null> {
    const operation = await this.findOperationOrThrow(tx, command);
    if (isOperationVoided(operation)) return null;
    assertPaymentUndoable(operation, {
      actorId: command.actor.id,
      hasActiveRefunds: await this.hasActiveRefunds(tx, command.orderId),
      now: command.now,
    });
    return this.voidOperation(
      tx,
      operation,
      { ...command, reason: PAYMENT_UNDO_VOID_REASON },
      currency,
    );
  }

  /** One operation of an order with all its records, voided ones included; null if none. */
  findOperation(
    tx: Prisma.TransactionClient,
    locationId: string,
    orderId: string,
    operationId: string,
  ): Promise<PaymentOperationWithPayments | null> {
    return tx.paymentOperation.findFirst({
      where: { id: operationId, orderId, locationId },
      include: operationInclude,
    });
  }

  /** Active payments minus active refunds of an order, certificates included. */
  async paidAmount(
    tx: Prisma.TransactionClient,
    orderId: string,
  ): Promise<Prisma.Decimal> {
    return paymentTotals(await this.activeRecords(tx, orderId)).paidAmount;
  }

  /** Whether the journal holds any record of the order, voided ones included. */
  async hasOperations(
    tx: Prisma.TransactionClient,
    orderId: string,
  ): Promise<boolean> {
    return (await tx.paymentOperation.count({ where: { orderId } })) > 0;
  }

  /**
   * Every certificate of a payment may pay its amount on the payment day: the checks of one
   * certificate in the contract order, then the scope of all of them together.
   */
  private assertCertificatesCanPay(
    parts: readonly CertificatePart[],
    accounts: Accounts,
    at: { brandId: string; locationId: string; occurredAt: Date },
    base: CertificateEligibleBase,
  ): void {
    if (!parts.length) return;
    const scoped = parts.map((part) => {
      const account = accounts.get(part.accountId);
      if (!account)
        throw new AppException(
          ErrorCode.CERTIFICATE_NOT_FOUND,
          HttpStatus.NOT_FOUND,
          { accountId: part.accountId },
        );
      this.loyalty.assertCanRedeem(CERTIFICATE, account, {
        brandId: at.brandId,
        locationId: at.locationId,
        occurredAt: at.occurredAt,
        amount: part.amount,
      });
      return {
        accountId: part.accountId,
        amount: part.amount,
        forServices: certificateColumns(account).forServices,
        forProducts: certificateColumns(account).forProducts,
      };
    });
    assertCertificateScope(scoped, base);
  }

  /** The operation of the order with all its records. 404 PAYMENT_OPERATION_NOT_FOUND. */
  private async findOperationOrThrow(
    tx: Prisma.TransactionClient,
    scope: Pick<VoidPaymentCommand, 'locationId' | 'orderId' | 'operationId'>,
  ): Promise<PaymentOperationWithPayments> {
    const operation = await this.findOperation(
      tx,
      scope.locationId,
      scope.orderId,
      scope.operationId,
    );
    if (!operation)
      throw new AppException(
        ErrorCode.PAYMENT_OPERATION_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return operation;
  }

  /**
   * Voids the payment a new one replaces; returns it with the records it had before. Its
   * certificates get their amounts back; one spent again by the new payment keeps the client
   * link the replaced payment made. `accounts` are locked and get the fresh state.
   */
  private async voidReplaced(
    tx: Prisma.TransactionClient,
    operationId: string,
    command: PaymentCommand,
    spentAgain: readonly CertificatePart[],
    accounts: Accounts,
  ): Promise<PaymentOperationWithPayments> {
    const previous = await tx.paymentOperation.findUniqueOrThrow({
      where: { id: operationId },
      include: { payments: { where: { voidedAt: null } } },
    });
    await this.voidRecords(
      tx,
      previous.id,
      PAYMENT_REPLACEMENT_VOID_REASON,
      command.actor,
    );
    const again = new Set(spentAgain.map((part) => part.accountId));
    await this.reverseAccounts(
      tx,
      previous.payments,
      { ...command, reason: PAYMENT_REPLACEMENT_VOID_REASON },
      accounts,
      again,
    );
    return previous;
  }

  /** REDEEM_REVERSAL of each record of a voided payment paid from a loyalty account. */
  private async reverseAccounts(
    tx: Prisma.TransactionClient,
    records: readonly Payment[],
    scope: Pick<
      VoidPaymentCommand,
      'locationId' | 'orderId' | 'bookingId' | 'reason' | 'actor'
    >,
    accounts: Accounts,
    keepLinkOf: ReadonlySet<string> = new Set(),
  ): Promise<void> {
    for (const record of records) {
      const type = accountTypeOf(record);
      if (!type) continue;
      // A refund to an account is never voided (assertVoidNotCertificateRefund).
      if (record.type !== PaymentType.PAYMENT) continue;
      const keepClientLink = keepLinkOf.has(record.accountId!);
      const account = await this.loyalty.reverseRedeem(tx, type, {
        accountId: record.accountId!,
        amount: record.amount,
        paymentId: record.id,
        orderId: scope.orderId,
        bookingId: scope.bookingId,
        locationId: scope.locationId,
        occurredAt: record.occurredAt,
        reason: scope.reason,
        keepClientLink,
        // Only a certificate links a client by paying; a bonus account always has its client.
        replacedPaymentIds:
          keepClientLink || type !== CERTIFICATE
            ? []
            : await this.replacedCertificateRecords(tx, record),
        actor: scope.actor,
      });
      accounts.set(account.id, account);
    }
  }

  /**
   * CERTIFICATE payment records of the same certificate that `record` replaced: back along the
   * replacement chain of the order, while each replaced operation spent this certificate.
   * Newest first.
   */
  private async replacedCertificateRecords(
    tx: Prisma.TransactionClient,
    record: Pick<Payment, 'operationId' | 'orderId' | 'accountId'>,
  ): Promise<string[]> {
    const ids: string[] = [];
    let operationId: string | null = record.operationId;
    while (operationId) {
      const operation: { replacesOperationId: string | null } | null =
        await tx.paymentOperation.findFirst({
          where: { id: operationId, orderId: record.orderId },
          select: { replacesOperationId: true },
        });
      if (!operation?.replacesOperationId) break;
      const replaced = await tx.payment.findFirst({
        where: {
          operationId: operation.replacesOperationId,
          orderId: record.orderId,
          type: PaymentType.PAYMENT,
          method: PaymentMethod.CERTIFICATE,
          accountId: record.accountId,
        },
        select: { id: true },
      });
      if (!replaced) break;
      ids.push(replaced.id);
      operationId = operation.replacesOperationId;
    }
    return ids;
  }

  /** Creates an operation with one record per part, all by its author. */
  private createOperation(
    tx: Prisma.TransactionClient,
    operation: NewPaymentOperation,
  ): Promise<PaymentOperationWithPayments> {
    const author = {
      createdById: operation.actor.id ?? null,
      createdByName: operation.actor.name,
    };
    return tx.paymentOperation.create({
      data: {
        locationId: operation.locationId,
        orderId: operation.orderId,
        type: operation.type,
        idempotencyKey: operation.idempotencyKey,
        requestHash: operation.requestHash,
        replacesOperationId: operation.replacesOperationId,
        orderReturnId: operation.orderReturnId,
        reason: operation.reason,
        ...author,
        payments: {
          create: operation.parts.map((part) => ({
            locationId: operation.locationId,
            orderId: operation.orderId,
            type: operation.type,
            method: part.method,
            amount: part.amount,
            accountId: part.accountId ?? null,
            bonusSpendScope: part.bonusSpendScope ?? null,
            currency: operation.currency,
            occurredAt: operation.occurredAt,
            ...author,
          })),
        },
      },
      include: operationInclude,
    });
  }

  /**
   * Voids the active records of `operation`; its certificate and bonus payments get their amounts back.
   * The change carries the operation with the records it voided.
   */
  private async voidOperation(
    tx: Prisma.TransactionClient,
    operation: PaymentOperationWithPayments,
    command: Pick<
      VoidPaymentCommand,
      'locationId' | 'orderId' | 'bookingId' | 'reason' | 'actor'
    >,
    currency: string,
  ): Promise<PaymentChange> {
    const records = operation.payments.filter((payment) => !payment.voidedAt);
    const accounts = await this.loyalty.lockAccounts(tx, recordAccountIds(records));
    await this.voidRecords(tx, operation.id, command.reason, command.actor);
    await this.reverseAccounts(tx, records, command, accounts);
    return this.change(
      PaymentChangeKind.VOIDED,
      { ...command, currency },
      { ...operation, payments: records },
      {
        previous: null,
        amountDue: null,
        reason: command.reason,
        certificateCodes: this.codes(accounts),
      },
    );
  }

  /** Displayed codes of locked certificate accounts, by id. */
  private codes(accounts: Accounts): Map<string, string> {
    return new Map(
      [...accounts.values()].flatMap((account) =>
        account.code
          ? [[account.id, formatCertificateCode(account.code)] as const]
          : [],
      ),
    );
  }

  private change(
    kind: PaymentChangeKind,
    scope: Pick<PaymentChange, 'locationId' | 'orderId' | 'currency'>,
    operation: PaymentOperationWithPayments,
    details: Pick<
      PaymentChange,
      'previous' | 'amountDue' | 'reason' | 'certificateCodes'
    >,
  ): PaymentChange {
    return {
      kind,
      locationId: scope.locationId,
      orderId: scope.orderId,
      currency: scope.currency,
      operation,
      ...details,
    };
  }

  private async hasActiveRefunds(
    tx: Prisma.TransactionClient,
    orderId: string,
  ): Promise<boolean> {
    const refunds = await tx.payment.count({
      where: { orderId, type: PaymentType.REFUND, voidedAt: null },
    });
    return refunds > 0;
  }

  private activeRecords(
    tx: Prisma.TransactionClient,
    orderId: string,
  ): Promise<Payment[]> {
    return tx.payment.findMany({
      where: { orderId, voidedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  private async voidRecords(
    tx: Prisma.TransactionClient,
    operationId: string,
    reason: string | null,
    actor: AuditActor,
  ): Promise<void> {
    await tx.payment.updateMany({
      where: { operationId, voidedAt: null },
      data: {
        voidedAt: new Date(),
        voidedById: actor.id ?? null,
        voidedByName: actor.name,
        voidReason: reason,
      },
    });
  }
}
