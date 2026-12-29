import { Logger } from '@nestjs/common';
import { MoneyUtils } from '../../../../../../shared/money/money.utils.js';
import { OnlineDeclineReason } from '../../../online/enums/online-decline-reason.enum.js';
import { OnlineOutcome } from '../../../online/enums/online-outcome.enum.js';
import { PageActionType } from '../../../online/enums/page-action-type.enum.js';
import { PaymentPageState } from '../../../online/enums/payment-page-state.enum.js';
import { ChargeCardCommand } from '../../../online/interfaces/charge-card-command.interface.js';
import { OnlinePaymentProvider } from '../../../online/interfaces/online-payment-provider.interface.js';
import { OnlineRefunds } from '../../../online/interfaces/online-refunds.interface.js';
import { OnlineSale } from '../../../online/interfaces/online-sale.interface.js';
import { OnlineTransaction } from '../../../online/interfaces/online-transaction.interface.js';
import { OpenPageCommand } from '../../../online/interfaces/open-page-command.interface.js';
import { OpenedPage } from '../../../online/interfaces/opened-page.interface.js';
import { OperationResult } from '../../../online/interfaces/operation-result.type.js';
import { PaymentPageSnapshot } from '../../../online/interfaces/payment-page-snapshot.interface.js';
import { ProviderRequest } from '../../../online/interfaces/provider-request.interface.js';
import { RefundCommand } from '../../../online/interfaces/refund-command.interface.js';
import { SavedCards } from '../../../online/interfaces/saved-cards.interface.js';
import { WebhookReading } from '../../../online/interfaces/webhook-reading.type.js';
import {
  BEPAID_AUTO_RETURN_SECONDS,
  BEPAID_CHECKOUT_URL,
  BEPAID_CODE,
  BEPAID_COUNTRY,
  BEPAID_CURRENCY,
} from '../constants/bepaid.constants.js';
import { BepaidAnswer } from '../interfaces/bepaid-answer.interface.js';
import { BepaidSettings } from '../interfaces/bepaid-settings.interface.js';
import { BepaidMapper } from '../mapping/bepaid.mapper.js';
import { JsonObject, JsonReader } from '../mapping/json-reader.js';
import { BepaidClient } from './bepaid.client.js';
import { BepaidRequestsReader } from './bepaid-requests.reader.js';

const { object, text } = JsonReader;

const UNKNOWN: OperationResult = {
  outcome: OnlineOutcome.UNKNOWN,
  transaction: null,
};

/** Answers that say the request was wrong, so nothing was started. Any other one without a transaction proves nothing. */
const REFUSED_STATUSES: ReadonlySet<number> = new Set([400, 401, 403, 422]);

export class BepaidPaymentProvider implements OnlinePaymentProvider {
  readonly code = BEPAID_CODE;
  readonly account: string;
  readonly isTest: boolean;
  readonly preAuthorize: BepaidRequestsReader;
  readonly refunds: OnlineRefunds = {
    partial: true,
    start: (command) => this.refund(command),
  };
  /** There is no call to delete a card at bePaid. */
  readonly savedCards: SavedCards = {
    charge: (command) => this.charge(command),
  };

  private readonly logger = new Logger(BepaidPaymentProvider.name);
  private readonly client: BepaidClient;

  constructor(settings: BepaidSettings) {
    this.account = settings.shopId;
    this.isTest = settings.isTest;
    this.client = new BepaidClient(settings);
    this.preAuthorize = new BepaidRequestsReader(settings);
  }

  supports({ countryCode, currency }: OnlineSale): boolean {
    return countryCode === BEPAID_COUNTRY && currency === BEPAID_CURRENCY;
  }

  async openPage(command: OpenPageCommand): Promise<OpenedPage> {
    const answer = await this.client.createPage(this.pageRequest(command));
    const checkout = object(answer.body.checkout);
    const ref = text(checkout.token);
    const url = text(checkout.redirect_url);
    if (!ref || !url)
      throw new Error(`bePaid did not open a page: ${reasonOf(answer)}`);
    if (!URL.canParse(url) || new URL(url).origin !== BEPAID_CHECKOUT_URL)
      throw new Error('bePaid gave a page on another site');
    return { ref, action: { type: PageActionType.REDIRECT, url } };
  }

  async fetchPage(ref: string): Promise<PaymentPageSnapshot> {
    try {
      const { status, body } = await this.client.page(ref);
      const checkout = object(body.checkout);
      if (status !== 200 || text(checkout.shop_id) !== this.account)
        return { state: PaymentPageState.UNKNOWN, transactions: [] };
      const found = object(checkout.gateway_response);
      const uid = Object.values(found)
        .map((value) => text(object(value).uid))
        .find((value) => value !== null);
      // The page itself knows neither the time of the payment nor the card.
      const transaction = uid ? await this.findTransaction(uid) : null;
      if (uid && !transaction)
        return { state: PaymentPageState.UNKNOWN, transactions: [] };
      return {
        state:
          checkout.expired === true || checkout.finished === true
            ? PaymentPageState.CLOSED
            : PaymentPageState.OPEN,
        transactions: transaction ? [transaction] : [],
      };
    } catch (error) {
      this.logger.warn(`bePaid did not tell about a page: ${nameOf(error)}`);
      return { state: PaymentPageState.UNKNOWN, transactions: [] };
    }
  }

  async findTransaction(uid: string): Promise<OnlineTransaction | null> {
    const answer = await this.client.transaction(uid);
    if (answer.status === 404) return null;
    const found = BepaidMapper.transaction(object(answer.body.transaction));
    if (!found)
      throw new Error(`bePaid did not show a transaction: ${reasonOf(answer)}`);
    return found;
  }

  async findOperation(operationId: string): Promise<OnlineTransaction | null> {
    const answer = await this.client.transactionsOf(operationId);
    if (answer.status === 404) return null;
    if (answer.status !== 200)
      throw new Error(`bePaid did not search: ${reasonOf(answer)}`);
    const { transaction, transactions } = answer.body;
    const rows: unknown[] = Array.isArray(transactions)
      ? transactions
      : transaction
        ? [transaction]
        : [];
    // The search is by our id, but a shared test shop may hold somebody else's.
    const found = rows
      .map((row) => {
        const outer = object(row);
        return BepaidMapper.transaction({
          ...outer,
          ...object(outer.transaction),
        });
      })
      .filter((row) => row?.operationId === operationId);
    if (rows.length && !found.length)
      throw new Error('bePaid found something unknown');
    return (
      found.find((row) => row?.outcome === OnlineOutcome.SUCCEEDED) ??
      found[0] ??
      null
    );
  }

  readWebhook(request: ProviderRequest): WebhookReading {
    return this.preAuthorize.webhook(request);
  }

  private charge(command: ChargeCardCommand): Promise<OperationResult> {
    return this.move('payments', command.operationId, {
      amount: MoneyUtils.toMinor(command.amount),
      currency: command.currency,
      description: command.description,
      tracking_id: command.operationId,
      notification_url: command.notifyUrl,
      language: 'ru',
      test: this.isTest,
      credit_card: { token: command.savedCardRef },
      additional_data: {
        card_on_file: {
          initiator: 'merchant',
          type: command.isRetry ? 'resubmission' : 'delayed_charge',
        },
      },
    });
  }

  private refund(command: RefundCommand): Promise<OperationResult> {
    return this.move('refunds', command.operationId, {
      parent_uid: command.paymentUid,
      amount: MoneyUtils.toMinor(command.amount),
      reason: command.reason,
      // Without its own id the answer carries the one of the payment.
      tracking_id: command.operationId,
    });
  }

  private async move(
    kind: 'payments' | 'refunds',
    operationId: string,
    request: JsonObject,
  ): Promise<OperationResult> {
    let answer: BepaidAnswer;
    try {
      answer = await this.client.move(kind, operationId, request);
    } catch (error) {
      this.logger.warn(
        `bePaid did not answer ${kind} ${operationId}: ${nameOf(error)}`,
      );
      return UNKNOWN;
    }
    const transaction = BepaidMapper.transaction(
      object(answer.body.transaction),
    );
    if (transaction) return { outcome: transaction.outcome, transaction };
    this.logger.warn(
      `bePaid refused ${kind} ${operationId}: ${reasonOf(answer)}`,
    );
    return REFUSED_STATUSES.has(answer.status)
      ? {
          outcome: OnlineOutcome.DECLINED,
          transaction: null,
          decline: {
            reason: OnlineDeclineReason.CONFIGURATION,
            canRetry: false,
            code: String(answer.status),
          },
        }
      : UNKNOWN;
  }

  private pageRequest(command: OpenPageCommand): JsonObject {
    return {
      test: this.isTest,
      transaction_type: 'payment',
      // One try per page: another one is another payment of ours.
      attempts: 1,
      order: {
        amount: MoneyUtils.toMinor(command.amount),
        currency: command.currency,
        description: command.description,
        tracking_id: command.operationId,
        expired_at: command.expiresAt.toISOString(),
        ...(command.saveCard && {
          additional_data: { contract: ['recurring', 'card_on_file'] },
        }),
      },
      settings: {
        return_url: command.returnUrl,
        fail_url: command.returnUrl,
        cancel_url: command.returnUrl,
        notification_url: command.notifyUrl,
        verification_url: command.preAuthorizeUrl,
        language: 'ru',
        auto_return: BEPAID_AUTO_RETURN_SECONDS,
        button_next_text: 'Вернуться в Klendo',
        // We ask for the consent ourselves.
        save_card_toggle: { display: false },
      },
      // Otherwise the page offers everything the shop has.
      payment_method: { types: ['credit_card'] },
      ...(command.payerEmail && { customer: { email: command.payerEmail } }),
    };
  }
}

/** For the log: the message of bePaid names a field, never a key or a card. */
function reasonOf({ status, body }: BepaidAnswer): string {
  const message = text(body.message) ?? text(object(body.response).message);
  return message ? `${status} ${message}` : String(status);
}

function nameOf(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown error';
}
