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
import { OnlineTransaction } from '../interfaces/online-transaction.interface.js';
import { OpenPageCommand } from '../interfaces/open-page-command.interface.js';
import { OpenedPage } from '../interfaces/opened-page.interface.js';
import { OperationResult } from '../interfaces/operation-result.type.js';
import { ProviderRequest } from '../interfaces/provider-request.interface.js';
import { SavedCards } from '../interfaces/saved-cards.interface.js';
import { ProviderStand } from './provider-stand.interface.js';

interface FakePage {
  command: OpenPageCommand;
  closed: boolean;
  uids: string[];
}

const SECRET = 'fake-secret';

/**
 * A provider in memory with habits other than those of the first real one: its page opens by a form, a refund ends
 * later, it never asks before a charge. Rules that pass with both do not depend on either.
 */
export class FakeOnlineProvider
  implements OnlinePaymentProvider, ProviderStand
{
  readonly code = 'fake';
  readonly account = 'fake-shop';
  readonly isTest = true;
  readonly provider = this;
  readonly sale = { countryCode: 'BY', currency: 'BYN' };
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
          outcome: OnlineOutcome.PENDING,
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

  private readonly pages = new Map<string, FakePage>();
  private readonly rows = new Map<string, OnlineTransaction>();
  private silent = false;
  private losesNext = false;

  supports(sale: { countryCode: string; currency: string }): boolean {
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
      action: {
        type: PageActionType.FORM_POST,
        url: 'https://pay.fake.test/form',
        fields: { ref, total: command.amount.toFixed(2) },
      },
    };
  }

  async fetchPage(ref: string) {
    const page = this.pages.get(ref);
    if (this.silent || !page)
      return { state: PaymentPageState.UNKNOWN, transactions: [] };
    return {
      state: page.closed ? PaymentPageState.CLOSED : PaymentPageState.OPEN,
      transactions: page.uids.map((uid) => this.rows.get(uid)!),
    };
  }

  async findOperation(operationId: string): Promise<OnlineTransaction | null> {
    this.assertHeard();
    return this.ofOperation(operationId);
  }

  async findTransaction(uid: string): Promise<OnlineTransaction | null> {
    this.assertHeard();
    return this.rows.get(uid) ?? null;
  }

  readWebhook({ body, headers }: ProviderRequest) {
    const reply = (status: number) => ({
      status,
      body: 'OK',
      contentType: 'text/plain',
    });
    if (headers['x-fake-signature'] !== sign(body))
      return { genuine: false as const, reply: reply(403) };
    const { operationId } = JSON.parse(body.toString()) as {
      operationId: string;
    };
    return { genuine: true as const, operationId, reply: reply(200) };
  }

  pay({ ref }: Pick<OpenedPage, 'ref'>, card: 'good' | 'empty' = 'good'): void {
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
    });
    page.uids.push(uid);
    page.closed = true;
  }

  expire({ ref }: Pick<OpenedPage, 'ref'>): void {
    this.pages.get(ref)!.closed = true;
  }

  goSilent(silent = true): void {
    this.silent = silent;
  }

  loseNextAnswer(): void {
    this.losesNext = true;
  }

  settle(outcome: OnlineOutcome = OnlineOutcome.SUCCEEDED): void {
    for (const row of this.rows.values())
      if (row.outcome === OnlineOutcome.PENDING) {
        row.outcome = outcome;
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

  webhook({ ref }: Pick<OpenedPage, 'ref'>): ProviderRequest {
    const { operationId } = this.pages.get(ref)!.command;
    const body = Buffer.from(JSON.stringify({ operationId }));
    return { body, headers: { 'x-fake-signature': sign(body) } };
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

  private assertHeard(): void {
    if (this.silent) throw new Error('fake provider is silent');
  }
}

function sign(body: Buffer): string {
  return createHmac('sha256', SECRET).update(body).digest('hex');
}
