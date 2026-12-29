import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../../../../database/database.service.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../../domain-events/interfaces/domain-event-message.interface.js';
import type { DomainEventData } from '../../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventInbox } from '../../../domain-events/services/domain-event-inbox.service.js';
import { NotificationsService } from '../../../notifications/services/notifications.service.js';
import { BILLING_MAIL_QUEUE } from '../../constants/billing-mail.constants.js';
import {
  SubscriptionCustomPlanRequested,
  SubscriptionNoticeDue,
  SubscriptionPaymentNotApplied,
  SubscriptionPaymentReceived,
  SubscriptionPaymentRefunded,
  SubscriptionPaymentRequested,
  SubscriptionPaymentReversed,
  SubscriptionPriceAgreed,
  SubscriptionRenewalStopped,
} from '../../events/billing.events.js';
import { BillingEmail } from '../../interfaces/billing-email.type.js';
import { ReceivedMoneyService } from '../../payments/online/services/received-money.service.js';
import { RefundLedgerService } from '../../payments/refunds/services/refund-ledger.service.js';
import { SubscriptionPaymentService } from '../../payments/services/subscription-payment.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { CustomPlanMailService } from '../services/custom-plan-mail.service.js';
import { OnlineMoneyMailService } from '../services/online-money-mail.service.js';
import { PaymentMailService } from '../services/payment-mail.service.js';
import { RenewalMailService } from '../services/renewal-mail.service.js';
import { SubscriptionNoticeMailService } from '../services/subscription-notice-mail.service.js';

type NoticeDue = DomainEventData<typeof SubscriptionNoticeDue>;
type PaymentRequested = DomainEventData<typeof SubscriptionPaymentRequested>;
type PaymentReceived = DomainEventData<typeof SubscriptionPaymentReceived>;
type PaymentNotApplied = DomainEventData<typeof SubscriptionPaymentNotApplied>;
type PaymentRefunded = DomainEventData<typeof SubscriptionPaymentRefunded>;
type PaymentReversed = DomainEventData<typeof SubscriptionPaymentReversed>;
type RenewalStopped = DomainEventData<typeof SubscriptionRenewalStopped>;
type CustomPlanRequested = DomainEventData<
  typeof SubscriptionCustomPlanRequested
>;

/**
 * Billing emails to the owners and the platform admin address. The emails are built from the
 * data of the moment of delivery and queued in one transaction with the mark of the event, so a
 * redelivered event sends nothing twice and a failed attempt is retried by the bus.
 */
@Injectable()
@DomainEventSubscriber(BILLING_MAIL_QUEUE)
export class BillingMailSubscriber {
  private readonly logger = new Logger(BillingMailSubscriber.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly inbox: DomainEventInbox,
    private readonly notifications: NotificationsService,
    private readonly subscriptions: SubscriptionService,
    private readonly payments: SubscriptionPaymentService,
    private readonly noticeMail: SubscriptionNoticeMailService,
    private readonly paymentMail: PaymentMailService,
    private readonly customPlanMail: CustomPlanMailService,
    private readonly money: ReceivedMoneyService,
    private readonly moneyMail: OnlineMoneyMailService,
    private readonly refunds: RefundLedgerService,
    private readonly renewalMail: RenewalMailService,
  ) {}

  /** The trial or the period is ending, access got limited or ended. */
  @OnDomainEvent(SubscriptionNoticeDue)
  async onNoticeDue(message: DomainEventMessage<NoticeDue>): Promise<void> {
    const { data } = message;
    const subscription = message.brandId
      ? await this.subscriptions.findByBrand(message.brandId)
      : null;
    const emails =
      subscription && data.endsAt
        ? await this.noticeMail.build(
            subscription,
            {
              kind: data.kind,
              anchorAt: new Date(data.endsAt),
              daysBefore: data.daysBefore ?? 0,
            },
            new Date(message.occurredAt),
          )
        : [];
    await this.queue(message, emails, `notice ${data.kind}`);
  }

  /** The owner asked to pay: a confirmation to the owners, the request to the admin address. */
  @OnDomainEvent(SubscriptionPaymentRequested)
  async onPaymentRequested(
    message: DomainEventMessage<PaymentRequested>,
  ): Promise<void> {
    const payment = await this.payments.findById(message.data.paymentId);
    const emails = await this.paymentMail.requested(
      payment,
      message.actor.id ?? null,
    );
    await this.queue(message, emails, `payment ${payment.id} requested`);
  }

  /** A payment was applied: the receipt to the owners, a word to the admin address when the business is suspended. */
  @OnDomainEvent(SubscriptionPaymentReceived)
  async onPaymentReceived(
    message: DomainEventMessage<PaymentReceived>,
  ): Promise<void> {
    if (message.data.complimentary) return;
    const payment = await this.payments.findById(message.data.paymentId);
    const emails = [
      ...(await this.paymentMail.received(payment)),
      ...(await this.moneyMail.acceptedWhileSuspended(payment)),
    ];
    await this.queue(message, emails, `payment ${payment.id} received`);
  }

  /** Online money bought nothing: the owners know that we are on it, the admin address decides. */
  @OnDomainEvent(SubscriptionPaymentNotApplied)
  async onPaymentNotApplied(
    message: DomainEventMessage<PaymentNotApplied>,
  ): Promise<void> {
    const [payment, money] = await this.paymentWithMoney(message.data);
    const emails = await this.moneyMail.notApplied(payment, money);
    await this.queue(message, emails, `payment ${payment.id} not applied`);
  }

  /** A dispute or a refund past us: the admin address. */
  @OnDomainEvent(SubscriptionPaymentReversed)
  async onPaymentReversed(
    message: DomainEventMessage<PaymentReversed>,
  ): Promise<void> {
    const [payment, money] = await this.paymentWithMoney(message.data);
    const emails = await this.moneyMail.reversed(payment, money);
    await this.queue(message, emails, `payment ${payment.id} reversed`);
  }

  /** A refund has succeeded: the owners. */
  @OnDomainEvent(SubscriptionPaymentRefunded)
  async onPaymentRefunded(
    message: DomainEventMessage<PaymentRefunded>,
  ): Promise<void> {
    const { paymentId, refundId } = message.data;
    const [payment, refund] = await Promise.all([
      this.payments.findById(paymentId),
      this.refunds.findById(refundId),
    ]);
    const money = refund.transactionId
      ? await this.refunds.findTransaction(refund.transactionId)
      : null;
    const emails = await this.moneyMail.refunded(payment, refund, money);
    await this.queue(message, emails, `payment ${payment.id} refunded`);
  }

  /** The owner asked for «Сеть»: the request to the admin address. */
  @OnDomainEvent(SubscriptionCustomPlanRequested)
  async onCustomPlanRequested(
    message: DomainEventMessage<CustomPlanRequested>,
  ): Promise<void> {
    const subscription = message.brandId
      ? await this.subscriptions.findByBrand(message.brandId)
      : null;
    const emails = subscription
      ? await this.customPlanMail.requested(
          subscription,
          message.actor.id ?? null,
          message.data.comment,
        )
      : [];
    await this.queue(message, emails, 'custom plan requested');
  }

  /** «Сеть» has its price: the owners. */
  @OnDomainEvent(SubscriptionPriceAgreed)
  async onPriceAgreed(message: DomainEventMessage): Promise<void> {
    const subscription = message.brandId
      ? await this.subscriptions.findByBrand(message.brandId)
      : null;
    const emails = subscription
      ? await this.customPlanMail.priceAgreed(subscription)
      : [];
    await this.queue(message, emails, 'price agreed');
  }

  /** Auto-renewal was switched off and not by the owner: they pay by themselves from now on. */
  @OnDomainEvent(SubscriptionRenewalStopped)
  async onRenewalStopped(
    message: DomainEventMessage<RenewalStopped>,
  ): Promise<void> {
    const subscription = message.brandId
      ? await this.subscriptions.findByBrand(message.brandId)
      : null;
    const emails = subscription
      ? await this.renewalMail.stopped(subscription, message.data)
      : [];
    await this.queue(message, emails, 'auto-renewal stopped');
  }

  private paymentWithMoney({ paymentId, transactionId }: PaymentReversed) {
    return Promise.all([
      this.payments.findById(paymentId),
      this.money.findById(transactionId),
    ]);
  }

  private async queue(
    message: DomainEventMessage,
    emails: BillingEmail[],
    what: string,
  ): Promise<void> {
    const queued = await this.db.$transaction(async (tx) => {
      if (!(await this.inbox.claim(tx, message, BILLING_MAIL_QUEUE)))
        return null;
      for (const email of emails) await this.notifications.enqueue(email, tx);
      return emails.length;
    });
    this.logger.log(
      queued === null
        ? `billing emails already handled: ${what} eventId=${message.id}`
        : `billing emails queued: ${what} brandId=${message.brandId} count=${queued}`,
    );
  }
}
