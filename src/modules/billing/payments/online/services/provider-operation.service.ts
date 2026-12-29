import { HttpStatus, Injectable } from '@nestjs/common';
import {
  PaymentRefund,
  Prisma,
  ProviderOperation,
  ProviderOperationKind,
  ProviderOperationState,
  ProviderTransaction,
  SavedCard,
  SubscriptionPayment,
} from '@prisma/client';
import { DatabaseService } from '../../../../../database/database.service.js';
import { AppException } from '../../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../../shared/validation/error-codes.enum.js';
import {
  AUTHORIZED_HOLD_MS,
  CHECK_CLAIM_MS,
  CHECKS_PER_RUN,
  FIRST_CHECK_MS,
  PAGE_OPENING_MS,
  PAGE_REUSE_MARGIN_MS,
} from '../constants/online-payment-timing.js';
import { OnlinePaymentProvider } from '../interfaces/online-payment-provider.interface.js';
import { OpenedPage } from '../interfaces/opened-page.interface.js';
import { OperationWithPayment } from '../interfaces/operation-with-payment.interface.js';

type Tx = Prisma.TransactionClient;

/** Owns ProviderOperation: what we asked the providers for and what became of it. */
@Injectable()
export class ProviderOperationService {
  constructor(private readonly db: DatabaseService) {}

  /** Written before the provider is called: whatever happens then, we know what to ask about. */
  async createPage(
    payment: SubscriptionPayment,
    provider: Pick<OnlinePaymentProvider, 'code' | 'account' | 'isTest'>,
    tx: Tx,
  ): Promise<void> {
    // Not the time of the request: a slow provider may have been asked about an earlier page since then.
    const now = new Date();
    await tx.providerOperation.create({
      data: {
        kind: ProviderOperationKind.PAGE,
        paymentId: payment.id,
        providerCode: provider.code,
        providerAccount: provider.account,
        amount: payment.amount,
        currency: payment.currency,
        isTest: provider.isTest,
        expiresAt: payment.expiresAt!,
        createdAt: now,
        nextCheckAt: after(now, FIRST_CHECK_MS),
      },
    });
  }

  /** Written with the payment, before the card is charged. */
  createCharge(
    payment: SubscriptionPayment,
    {
      providerCode,
      providerAccount,
      isTest,
    }: Pick<SavedCard, 'providerCode' | 'providerAccount' | 'isTest'>,
    tx: Tx,
    now: Date,
  ): Promise<ProviderOperation> {
    return tx.providerOperation.create({
      data: {
        kind: ProviderOperationKind.CHARGE,
        paymentId: payment.id,
        providerCode,
        providerAccount,
        amount: payment.amount,
        currency: payment.currency,
        isTest,
        expiresAt: payment.expiresAt!,
        createdAt: now,
        nextCheckAt: after(now, FIRST_CHECK_MS),
      },
    });
  }

  /** Written in the transaction of the refund, before the provider is called. */
  async createRefund(
    refund: Pick<PaymentRefund, 'paymentId' | 'amount' | 'currency'>,
    { providerCode, providerAccount, isTest }: ProviderTransaction,
    tx: Tx,
    now: Date,
  ): Promise<ProviderOperation> {
    return tx.providerOperation.create({
      data: {
        kind: ProviderOperationKind.REFUND,
        paymentId: refund.paymentId,
        providerCode,
        providerAccount,
        amount: refund.amount,
        currency: refund.currency,
        isTest,
        expiresAt: now,
        createdAt: now,
        nextCheckAt: after(now, FIRST_CHECK_MS),
      },
    });
  }

  find(id: string, tx: Tx = this.db): Promise<OperationWithPayment | null> {
    return tx.providerOperation.findUnique({
      where: { id },
      include: { payment: true },
    });
  }

  /** The page of a payment: it has one at most. */
  pageOf(
    paymentId: string,
    tx: Tx = this.db,
  ): Promise<ProviderOperation | null> {
    return tx.providerOperation.findFirst({
      where: { paymentId, kind: ProviderOperationKind.PAGE },
    });
  }

  /** What takes the money of a payment: its page or the charge of a card. */
  takingOf(
    paymentId: string,
    tx: Tx = this.db,
  ): Promise<ProviderOperation | null> {
    return tx.providerOperation.findFirst({
      where: {
        paymentId,
        kind: {
          in: [ProviderOperationKind.PAGE, ProviderOperationKind.CHARGE],
        },
      },
    });
  }

  /** False: the payment was closed while the provider was opening the page. */
  async saveOpened(
    id: string,
    { ref, expiresAt, action }: OpenedPage,
  ): Promise<boolean> {
    const { count } = await this.db.providerOperation.updateMany({
      where: { id, state: ProviderOperationState.CREATED },
      data: {
        state: ProviderOperationState.OPEN,
        externalRef: ref,
        expiresAt,
        pageAction: action as unknown as Prisma.InputJsonObject,
      },
    });
    return count > 0;
  }

  /** Nobody has got the address of the page, so nobody can pay on it. */
  async dropUnopened(paymentId: string, tx: Tx): Promise<void> {
    await tx.providerOperation.updateMany({
      where: {
        paymentId,
        kind: ProviderOperationKind.PAGE,
        state: ProviderOperationState.CREATED,
      },
      data: { state: ProviderOperationState.NOT_STARTED, nextCheckAt: null },
    });
  }

  /** The same page may be shown again: nobody is paying on it and there is time left. */
  async isPageOffered(paymentId: string, tx: Tx, now: Date): Promise<boolean> {
    const page = await this.pageOf(paymentId, tx);
    return (
      page?.state === ProviderOperationState.OPEN &&
      !page.authorizedAt &&
      page.expiresAt > after(now, PAGE_REUSE_MARGIN_MS)
    );
  }

  /** Nothing takes the place of a payment whose page is being opened or whose money is moving. */
  async assertLeftAlone(paymentId: string, tx: Tx, now: Date): Promise<void> {
    const taking = await this.takingOf(paymentId, tx);
    if (!taking) return;
    if (taking.kind === ProviderOperationKind.PAGE && isOpening(taking, now))
      throw new AppException(ErrorCode.PAYMENT_OPENING, HttpStatus.CONFLICT);
    if (isCharging(taking) || isHeld(taking, now))
      throw new AppException(
        ErrorCode.PAYMENT_IN_PROGRESS,
        HttpStatus.CONFLICT,
      );
  }

  async assertAllLeftAlone(
    payments: Pick<SubscriptionPayment, 'id'>[],
    tx: Tx,
    now: Date,
  ): Promise<void> {
    for (const { id } of payments) await this.assertLeftAlone(id, tx, now);
  }

  /** The provider may be taking the money right now, by another transaction than the one known to have ended. */
  async isMoneyMoving(
    paymentId: string,
    endedUid: string | null,
    tx: Tx,
    now: Date,
  ): Promise<boolean> {
    const taking = await this.takingOf(paymentId, tx);
    return (
      !!taking &&
      (isCharging(taking) ||
        (isHeld(taking, now) && taking.authorizedUid !== endedUid))
    );
  }

  /** A paid one stays paid: a slow check may come with an older answer. */
  async update(
    id: string,
    data: Pick<
      Prisma.ProviderOperationUncheckedUpdateInput,
      'state' | 'nextCheckAt' | 'authorizedAt' | 'authorizedUid' | 'declineCode'
    >,
    tx: Tx = this.db,
  ): Promise<void> {
    await tx.providerOperation.updateMany({
      where: { id, state: { not: ProviderOperationState.SUCCEEDED } },
      data,
    });
  }

  /** Operations whose time to ask has come. The next time is moved at once: a broken one does not hold the rest. */
  async claimDue(now: Date): Promise<string[]> {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      UPDATE "ProviderOperation" SET "nextCheckAt" = ${after(now, CHECK_CLAIM_MS)}
      WHERE "id" IN (
        SELECT "id" FROM "ProviderOperation" WHERE "nextCheckAt" <= ${now}
        ORDER BY "nextCheckAt" LIMIT ${CHECKS_PER_RUN} FOR UPDATE SKIP LOCKED
      )
      RETURNING "id"`;
    return rows.map(({ id }) => id);
  }
}

/** The provider has been asked just now and has not answered. */
export function isOpening(
  { state, createdAt }: Pick<ProviderOperation, 'state' | 'createdAt'>,
  now: Date,
): boolean {
  return (
    state === ProviderOperationState.CREATED &&
    after(createdAt, PAGE_OPENING_MS) > now
  );
}

/** A card is being charged: the end is known to the provider alone. */
function isCharging({
  kind,
  state,
}: Pick<ProviderOperation, 'kind' | 'state'>): boolean {
  return (
    kind === ProviderOperationKind.CHARGE &&
    (state === ProviderOperationState.CREATED ||
      state === ProviderOperationState.OPEN)
  );
}

/** «May I take this money?» was answered with yes a short while ago. */
function isHeld(
  { state, authorizedAt }: Pick<ProviderOperation, 'state' | 'authorizedAt'>,
  now: Date,
): boolean {
  return (
    state === ProviderOperationState.OPEN &&
    !!authorizedAt &&
    after(authorizedAt, AUTHORIZED_HOLD_MS) > now
  );
}

function after(moment: Date, ms: number): Date {
  return new Date(moment.getTime() + ms);
}
