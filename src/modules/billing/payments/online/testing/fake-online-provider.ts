import { createHmac, randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { OnlineDeclineReason } from '../enums/online-decline-reason.enum.js';
import { OnlineOutcome } from '../enums/online-outcome.enum.js';
import { OnlineTransactionKind } from '../enums/online-transaction-kind.enum.js';
import { PageActionType } from '../enums/page-action-type.enum.js';
import { PaymentPageState } from '../enums/payment-page-state.enum.js';
import { ChargeCardCommand } from '../interfaces/charge-card-command.interface.js';
import { OnlinePaymentProvider } from '../interfaces/online-payment-provider.interface.js';
import { OnlineRefunds } from '../interfaces/online-refunds.interface.js';
import { OnlineSale } from '../interfaces/online-sale.interface.js';
import { OnlineTransaction } from '../interfaces/online-transaction.interface.js';
import { OpenPageCommand } from '../interfaces/open-page-command.interface.js';
import { OpenedPage } from '../interfaces/opened-page.interface.js';
import { OperationRef } from '../interfaces/operation-ref.interface.js';
import { OperationResult } from '../interfaces/operation-result.type.js';
import { PageRef } from '../interfaces/page-ref.interface.js';
import { PaymentPageSnapshot } from '../interfaces/payment-page-snapshot.interface.js';
import { ProviderRequest } from '../interfaces/provider-request.interface.js';
import { SavedCards } from '../interfaces/saved-cards.interface.js';
import { WebhookReading } from '../interfaces/webhook-reading.type.js';
import { ProviderStand } from './provider-stand.interface.js';

interface FakePage {
  command: OpenPageCommand;
  closed: boolean;
  uids: string[];
}

/** Shops of one provider have one address for notifications and different secrets. */
const secretOf = (account: string) => `secret-of-${account}`;

/**
 * A provider in memory with habits other than those of the first real one: its page opens by a form, a refund ends
 * later, it never asks before a charge. Rules that pass with both do not depend on either.
 */
export class FakeOnlineProvider
  implements OnlinePaymentProvider, ProviderStand
{
  readonly code = 'fake';
  readonly isTest = true;
  sells = true;
  readonly provider = this;
  readonly sale: OnlineSale = { countryCode: 'BY', currency: 'BYN' };
  readonly refunds: OnlineRefunds = {
    partial: true,
    start: async (command) =>
      this.answer(command.operationId, () => {
        const left = this.leftOf(command.paymentUid);
        if (left.lt(command.amount)) return null;
        return this.record({
          operationId: command.operationId,
          parentUid: command.paymentUid,
          kind: OnlineTransactionKind.REFUND,
          outcome: this.refundOutcome,
          amount: command.amount,
          currency: command.currency,
        });
      }),
  };
  readonly savedCards: SavedCards = {
    charge: (command) => this.charge(command),
  };

  /** What the bank says to the next charges of a saved card. */
  chargeOutcome: OnlineOutcome = OnlineOutcome.SUCCEEDED;

  /** What it says to the next refunds. */
  refundOutcome: OnlineOutcome = OnlineOutcome.PENDING;

  private readonly pages = new Map<string, FakePage>();
  private readonly rows = new Map<string, OnlineTransaction>();
  private silent = false;
  private losesNext = false;

  constructor(readonly account = 'fake-shop') {}

  supports(sale: OnlineSale): boolean {
    return (
      sale.countryCode === this.sale.countryCode &&
      sale.currency === this.sale.currency
    );
  }

  async openPage(command: OpenPageCommand): Promise<OpenedPage> {
    this.assertHeard();
    const ref = `page-${randomUUID()}`;
    this.pages.set(ref, { command, closed: false, uids: [] });
    return {
      ref,
      expiresAt: command.expiresAt,
      action: {
        type: PageActionType.FORM_POST,
        url: 'https://pay.fake.test/form',
        fields: { ref, total: command.amount.toFixed(2) },
      },
    };
  }

  async fetchPage({ ref }: PageRef): Promise<PaymentPageSnapshot> {
    const page = this.pages.get(ref);
    if (this.silent || !page)
      return { state: PaymentPageState.UNKNOWN, transactions: [] };
    return {
      state: page.closed ? PaymentPageState.CLOSED : PaymentPageState.OPEN,
      transactions: page.uids.map((uid) => this.rows.get(uid)!),
    };
  }

  async findOperation({
    operationId,
  }: OperationRef): Promise<OnlineTransaction | null> {
    this.assertHeard();
    return this.ofOperation(operationId);
  }

  async findTransaction(uid: string): Promise<OnlineTransaction | null> {
    this.assertHeard();
    return this.rows.get(uid) ?? null;
  }

  readWebhook({ body, headers }: ProviderRequest): WebhookReading {
    const reply = (status: number) => ({
      status,
      body: 'OK',
      contentType: 'text/plain',
    });
    if (headers['x-fake-signature'] !== sign(body, this.account))
      return { genuine: false, reply: reply(403) };
    const { operationId = null, transactionUid = null } = JSON.parse(
      body.toString(),
    ) as { operationId?: string; transactionUid?: string };
    return { genuine: true, operationId, transactionUid, reply: reply(200) };
  }

  /** `differs`: what the provider took is not what it was asked to take. */
  pay(
    { ref }: PageRef,
    card: 'good' | 'empty',
    differs: Partial<OnlineTransaction> = {},
  ): void {
    const page = this.pages.get(ref)!;
    const { command } = page;
    const { uid } = this.record({
      operationId: command.operationId,
      kind: OnlineTransactionKind.PAYMENT,
      outcome:
        card === 'good' ? OnlineOutcome.SUCCEEDED : OnlineOutcome.DECLINED,
      amount: command.amount,
      currency: command.currency,
      savedCardRef:
        card === 'good' && command.saveCard ? `card-${randomUUID()}` : null,
      ...differs,
    });
    page.uids.push(uid);
    page.closed = true;
  }

  expire({ ref }: PageRef): void {
    this.pages.get(ref)!.closed = true;
  }

  goSilent(): void {
    this.silent = true;
  }

  hearAgain(): void {
    this.silent = false;
  }

  /** What was on its way is not found any more. */
  forget(): void {
    for (const [uid, { outcome }] of this.rows)
      if (outcome === OnlineOutcome.PENDING) this.rows.delete(uid);
  }

  loseNextAnswer(): void {
    this.losesNext = true;
  }

  /** `refused`: also what it has refused before, it was a mistake. */
  settle({ refused = false } = {}): void {
    for (const row of this.rows.values())
      if (
        row.outcome === OnlineOutcome.PENDING ||
        (refused &&
          row.outcome === OnlineOutcome.DECLINED &&
          row.kind === OnlineTransactionKind.REFUND)
      ) {
        row.outcome = OnlineOutcome.SUCCEEDED;
        row.paidAt = new Date();
      }
  }

  moved(kind: 'payment' | 'refund'): number {
    const wanted =
      kind === 'payment'
        ? OnlineTransactionKind.PAYMENT
        : OnlineTransactionKind.REFUND;
    return [...this.rows.values()].filter(
      (row) => row.kind === wanted && row.outcome !== OnlineOutcome.DECLINED,
    ).length;
  }

  webhook({ ref }: PageRef): ProviderRequest {
    const { operationId } = this.pages.get(ref)!.command;
    return this.signed({ operationId });
  }

  /** The same with the last transaction by its name. */
  webhookWithTransaction({ ref }: PageRef): ProviderRequest {
    const { command, uids } = this.pages.get(ref)!;
    return this.signed({
      operationId: command.operationId,
      transactionUid: uids.at(-1),
    });
  }

  dispute(page: PageRef): ProviderRequest {
    return this.takeBack(page, OnlineTransactionKind.CHARGEBACK);
  }

  /** In the office of the provider, past us. */
  refundOutside(page: PageRef): ProviderRequest {
    return this.takeBack(page, OnlineTransactionKind.REFUND);
  }

  private takeBack(
    { ref }: PageRef,
    kind: OnlineTransactionKind,
  ): ProviderRequest {
    const payment = this.rows.get(this.pages.get(ref)!.uids[0])!;
    const { uid } = this.record({
      operationId: null,
      parentUid: payment.uid,
      kind,
      outcome: OnlineOutcome.SUCCEEDED,
      amount: payment.amount,
      currency: payment.currency,
    });
    return this.signed({ transactionUid: uid });
  }

  private charge(command: ChargeCardCommand): Promise<OperationResult> {
    return this.answer(command.operationId, () =>
      this.record({
        operationId: command.operationId,
        kind: OnlineTransactionKind.PAYMENT,
        outcome: this.chargeOutcome,
        amount: command.amount,
        currency: command.currency,
        savedCardRef: command.savedCardRef,
      }),
    );
  }

  /** `act` returns null when the provider refuses to begin. */
  private async answer(
    operationId: string,
    act: () => OnlineTransaction | null,
  ): Promise<OperationResult> {
    const unknown = {
      outcome: OnlineOutcome.UNKNOWN,
      transaction: null,
    } as const;
    if (this.silent) return unknown;
    const transaction = this.ofOperation(operationId) ?? act();
    if (this.losesNext) {
      this.losesNext = false;
      return unknown;
    }
    return transaction
      ? { outcome: transaction.outcome, transaction }
      : {
          outcome: OnlineOutcome.DECLINED,
          transaction: null,
          decline: {
            reason: OnlineDeclineReason.DECLINED,
            canRetry: false,
            code: null,
          },
        };
  }

  private record(
    row: Pick<
      OnlineTransaction,
      'operationId' | 'kind' | 'outcome' | 'amount' | 'currency'
    > &
      Partial<OnlineTransaction>,
  ): OnlineTransaction {
    const full: OnlineTransaction = {
      uid: randomUUID(),
      parentUid: null,
      isTest: this.isTest,
      paidAt: row.outcome === OnlineOutcome.SUCCEEDED ? new Date() : null,
      card: {
        brand: 'visa',
        last4: '4242',
        expiresMonth: 12,
        expiresYear: 2030,
      },
      savedCardRef: null,
      receiptUrl: null,
      decline:
        row.outcome === OnlineOutcome.DECLINED
          ? {
              reason: OnlineDeclineReason.INSUFFICIENT_FUNDS,
              canRetry: true,
              code: 'empty',
            }
          : null,
      ...row,
    };
    this.rows.set(full.uid, full);
    return full;
  }

  private leftOf(paymentUid: string): Prisma.Decimal {
    return [...this.rows.values()]
      .filter((row) => row.parentUid === paymentUid)
      .reduce(
        (left, { amount }) => left.minus(amount),
        this.rows.get(paymentUid)!.amount,
      );
  }

  private ofOperation(operationId: string): OnlineTransaction | null {
    return (
      [...this.rows.values()].find((row) => row.operationId === operationId) ??
      null
    );
  }

  private signed(payload: object): ProviderRequest {
    const body = Buffer.from(JSON.stringify(payload));
    return {
      body,
      headers: { 'x-fake-signature': sign(body, this.account) },
    };
  }

  private assertHeard(): void {
    if (this.silent) throw new Error('fake provider is silent');
  }
}

function sign(body: Buffer, account: string): string {
  return createHmac('sha256', secretOf(account)).update(body).digest('hex');
}
