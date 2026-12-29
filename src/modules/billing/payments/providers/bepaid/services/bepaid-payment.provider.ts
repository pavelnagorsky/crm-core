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
import { OperationRef } from '../../../online/interfaces/operation-ref.interface.js';
import { OperationResult } from '../../../online/interfaces/operation-result.type.js';
import { PageRef } from '../../../online/interfaces/page-ref.interface.js';
import { PaymentPageSnapshot } from '../../../online/interfaces/payment-page-snapshot.interface.js';
import { PreAuthorizeCheck } from '../../../online/interfaces/pre-authorize-check.interface.js';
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
import { BEPAID_UNPROVEN_CODES } from '../constants/bepaid-decline-codes.js';
import { BepaidAnswer } from '../interfaces/bepaid-answer.interface.js';
import { BepaidSettings } from '../interfaces/bepaid-settings.interface.js';
import { BepaidMapper } from '../mapping/bepaid.mapper.js';
import { JsonObject, JsonReader } from '../mapping/json-reader.js';
import { BepaidClient } from './bepaid.client.js';
import { BepaidPreAuthorizeCheck } from './bepaid-pre-authorize.check.js';
import { BepaidWebhookReader } from './bepaid-webhook.reader.js';

const { object, text } = JsonReader;

const UNKNOWN: OperationResult = {
  outcome: OnlineOutcome.UNKNOWN,
  transaction: null,
};

const UNKNOWN_PAGE: PaymentPageSnapshot = {
  state: PaymentPageState.UNKNOWN,
  transactions: [],
};

/** Answers that say the request was wrong, so nothing was started. Any other one without a transaction proves nothing. */
const REFUSED_STATUSES: ReadonlySet<number> = new Set([400, 401, 403, 422]);

export class BepaidPaymentProvider implements OnlinePaymentProvider {
  readonly code = BEPAID_CODE;
  readonly account: string;
  readonly isTest: boolean;
  readonly preAuthorize: PreAuthorizeCheck;
  readonly refunds: OnlineRefunds = {
    partial: true,
    start: (command) => this.refund(command),
  };
  readonly savedCards: SavedCards = {
    charge: (command) => this.charge(command),
  };

  private readonly logger = new Logger(BepaidPaymentProvider.name);
  private readonly client: BepaidClient;
  private readonly webhooks: BepaidWebhookReader;

  constructor(private readonly settings: BepaidSettings) {
    this.account = settings.shopId;
    this.isTest = settings.isTest;
    this.client = new BepaidClient(settings);
    this.webhooks = new BepaidWebhookReader(settings);
    this.preAuthorize = new BepaidPreAuthorizeCheck(settings);
  }

  supports({ countryCode, currency }: OnlineSale): boolean {
    return (
      this.settings.sells &&
      countryCode === BEPAID_COUNTRY &&
      currency === BEPAID_CURRENCY
    );
  }

  async openPage(command: OpenPageCommand): Promise<OpenedPage> {
    const answer = await this.client.createPage(this.pageRequest(command));
    const checkout = object(answer.body?.checkout);
    const ref = text(checkout.token);
    const url = text(checkout.redirect_url);
    if (!ref || !url)
      throw new Error(`bePaid did not open a page: ${reasonOf(answer)}`);
    if (!URL.canParse(url) || new URL(url).origin !== BEPAID_CHECKOUT_URL)
      throw new Error('bePaid gave a page on another site');
    return {
      ref,
      expiresAt: command.expiresAt,
      action: { type: PageActionType.REDIRECT, url },
    };
  }

  async fetchPage({ ref }: PageRef): Promise<PaymentPageSnapshot> {
    try {
      const { status, body } = await this.client.page(ref);
      const checkout = object(body?.checkout);
      if (status !== 200 || text(checkout.shop_id) !== this.account)
        return UNKNOWN_PAGE;
      const uids = Object.values(object(checkout.gateway_response)).flatMap(
        (value) => text(object(value).uid) ?? [],
      );
      // The page itself knows neither the time of the payment nor the card.
      const transactions = await Promise.all(
        uids.map((uid) => this.findTransaction(uid)),
      );
      if (transactions.includes(null)) return UNKNOWN_PAGE;
      return {
        state: pageState(checkout, uids.length > 0),
        transactions: transactions as OnlineTransaction[],
      };
    } catch (error) {
      this.logger.warn(`bePaid did not tell about a page: ${messageOf(error)}`);
      return UNKNOWN_PAGE;
    }
  }

  async findTransaction(uid: string): Promise<OnlineTransaction | null> {
    const answer = await this.client.transaction(uid);
    if (knowsNothing(answer)) return null;
    const found = BepaidMapper.transaction(object(answer.body?.transaction));
    if (!found)
      throw new Error(`bePaid did not show a transaction: ${reasonOf(answer)}`);
    return found;
  }

  async findOperation({
    operationId,
    kind,
  }: OperationRef): Promise<OnlineTransaction | null> {
    const answer = await this.client.transactionsOf(operationId);
    if (knowsNothing(answer)) return null;
    const rows = answer.body?.transactions;
    if (answer.status !== 200 || !Array.isArray(rows))
      throw new Error(`bePaid did not search: ${reasonOf(answer)}`);
    const found = rows.map((row: unknown) => {
      const outer = object(row);
      const transaction = BepaidMapper.transaction({
        ...outer,
        ...object(outer.transaction),
      });
      if (transaction?.operationId !== operationId)
        throw new Error('bePaid found something unknown');
      return transaction;
    });
    // A refund made in the cabinet of bePaid carries the id of its payment.
    return (
      found
        .filter((row) => row.kind === kind)
        .sort((a, b) => certaintyOf(a) - certaintyOf(b))[0] ?? null
    );
  }

  readWebhook(request: ProviderRequest): WebhookReading {
    return this.webhooks.read(request);
  }

  private async charge(command: ChargeCardCommand): Promise<OperationResult> {
    return this.move('payments', command, {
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
          type: command.afterDecline ? 'resubmission' : 'delayed_charge',
        },
      },
    });
  }

  private async refund(command: RefundCommand): Promise<OperationResult> {
    return this.move('refunds', command, {
      parent_uid: command.paymentUid,
      amount: MoneyUtils.toMinor(command.amount),
      reason: command.reason,
      // Without its own id the answer carries the one of the payment.
      tracking_id: command.operationId,
    });
  }

  private async move(
    kind: 'payments' | 'refunds',
    { operationId, isRepeat }: Pick<RefundCommand, 'operationId' | 'isRepeat'>,
    request: JsonObject,
  ): Promise<OperationResult> {
    let answer: BepaidAnswer;
    try {
      answer = await this.client.move(kind, operationId, request);
    } catch (error) {
      this.logger.warn(
        `bePaid did not answer ${kind} ${operationId}: ${messageOf(error)}`,
      );
      return UNKNOWN;
    }
    const transaction = BepaidMapper.transaction(
      object(answer.body?.transaction),
    );
    if (transaction) return { outcome: transaction.outcome, transaction };
    this.logger.warn(
      `bePaid refused ${kind} ${operationId}: ${reasonOf(answer)}`,
    );
    return !isRepeat && refusedToBegin(answer)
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

/** Without a transaction on it only the end of its time proves that nobody paid. */
function pageState(checkout: JsonObject, paid: boolean): PaymentPageState {
  if (checkout.expired === true) return PaymentPageState.CLOSED;
  if (checkout.finished === false) return PaymentPageState.OPEN;
  return checkout.finished === true && paid
    ? PaymentPageState.CLOSED
    : PaymentPageState.UNKNOWN;
}

/** A 404 of bePaid itself, not of something on the way to it. */
function knowsNothing({ status, body }: BepaidAnswer): boolean {
  return status === 404 && body !== null;
}

/** The request was wrong, so nothing was started. */
function refusedToBegin({ status, body }: BepaidAnswer): boolean {
  if (!REFUSED_STATUSES.has(status) || !body || body.transaction) return false;
  const code = text(body.code) ?? text(object(body.response).code);
  return !BEPAID_UNPROVEN_CODES.has(code ?? '');
}

/** The lower, the more it matters: money that moved, then money that may, then a refusal. */
function certaintyOf({ outcome }: OnlineTransaction): number {
  if (outcome === OnlineOutcome.SUCCEEDED) return 0;
  return outcome === OnlineOutcome.DECLINED || outcome === OnlineOutcome.EXPIRED
    ? 2
    : 1;
}

/** For the log. */
function reasonOf({ status, body }: BepaidAnswer): string {
  const message = text(body?.message) ?? text(object(body?.response).message);
  return message ? `${status} ${message.slice(0, 200)}` : String(status);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
