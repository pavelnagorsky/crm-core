import {
  NotAppliedReason,
  SubscriptionNoticeKind,
  SubscriptionPayment,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { AuditActorRole } from '../../../audit/enums/audit-actor-role.enum.js';
import type { DomainEventMessage } from '../../../domain-events/interfaces/domain-event-message.interface.js';
import { BILLING_MAIL_QUEUE } from '../../constants/billing-mail.constants.js';
import { BillingMailSubscriber } from './billing-mail.subscriber.js';

const TX = { tx: true };
const PAYMENT = { id: 'pay-1', brandId: 'brand-1' } as SubscriptionPayment;
const MONEY = { id: 'money-1' };

function message<T>(
  type: string,
  data: T,
  actorId?: string,
): DomainEventMessage<T> {
  return {
    id: 'event-1',
    type,
    version: 1,
    occurredAt: '2026-11-28T08:00:00.000Z',
    brandId: 'brand-1',
    locationId: null,
    actor: { id: actorId, name: 'Владелец', role: AuditActorRole.OWNER },
    subject: null,
    data,
  };
}

const REFUND = { id: 'refund-1' };

function setup(claimed = true) {
  const db = {
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(TX)),
  };
  const inbox = { claim: vi.fn().mockResolvedValue(claimed) };
  const notifications = { enqueue: vi.fn().mockResolvedValue({}) };
  const subscription = { id: 'sub-1', brandId: 'brand-1' };
  const subscriptions = {
    findByBrand: vi.fn().mockResolvedValue(subscription),
  };
  const payments = { findById: vi.fn().mockResolvedValue(PAYMENT) };
  const noticeMail = {
    build: vi.fn().mockResolvedValue(['notice-a', 'notice-b']),
  };
  const paymentMail = {
    requested: vi.fn().mockResolvedValue(['requested']),
    received: vi.fn().mockResolvedValue(['received']),
  };
  const customPlanMail = {
    requested: vi.fn().mockResolvedValue(['custom-plan']),
  };
  const moneyMail = {
    notApplied: vi.fn().mockResolvedValue(['held', 'admin']),
    reversed: vi.fn().mockResolvedValue(['admin']),
    refunded: vi.fn().mockResolvedValue(['refunded']),
    acceptedWhileSuspended: vi.fn().mockResolvedValue([]),
  };
  const subscriber = new BillingMailSubscriber(
    db as never,
    inbox as never,
    notifications as never,
    subscriptions as never,
    payments as never,
    noticeMail as never,
    paymentMail as never,
    customPlanMail as never,
    { findById: vi.fn().mockResolvedValue(MONEY) } as never,
    moneyMail as never,
    { findById: vi.fn().mockResolvedValue(REFUND) } as never,
    { stopped: vi.fn().mockResolvedValue(['stopped']) } as never,
  );
  return {
    subscriber,
    inbox,
    notifications,
    subscription,
    noticeMail,
    paymentMail,
    customPlanMail,
    moneyMail,
  };
}

describe('BillingMailSubscriber', () => {
  it('tells about money that needs a person', async () => {
    const ctx = setup();
    const data = {
      subscriptionId: 'sub-1',
      paymentId: 'pay-1',
      transactionId: 'money-1',
    };
    await ctx.subscriber.onPaymentNotApplied(
      message('billing.payment-not-applied', {
        ...data,
        reason: NotAppliedReason.MISMATCH,
      }),
    );
    expect(ctx.moneyMail.notApplied).toHaveBeenCalledWith(PAYMENT, MONEY);
    await ctx.subscriber.onPaymentReversed(
      message('billing.payment-reversed', data),
    );
    expect(ctx.moneyMail.reversed).toHaveBeenCalledWith(PAYMENT, MONEY);
    expect(ctx.notifications.enqueue.mock.calls).toEqual([
      ['held', TX],
      ['admin', TX],
      ['admin', TX],
    ]);
  });

  it('tells the owners about a refund', async () => {
    const ctx = setup();
    await ctx.subscriber.onPaymentRefunded(
      message('billing.payment-refunded', {
        subscriptionId: 'sub-1',
        paymentId: PAYMENT.id,
        refundId: REFUND.id,
      }),
    );
    expect(ctx.moneyMail.refunded).toHaveBeenCalledWith(PAYMENT, REFUND, null);
    expect(ctx.notifications.enqueue.mock.calls).toEqual([['refunded', TX]]);
  });

  it('queues the notice emails with the mark of the event in one transaction', async () => {
    const ctx = setup();

    await ctx.subscriber.onNoticeDue(
      message('billing.subscription-notice-due', {
        subscriptionId: 'sub-1',
        kind: SubscriptionNoticeKind.TRIAL_ENDING,
        endsAt: '2026-11-30T21:00:00.000Z',
        daysBefore: 3,
      }),
    );

    expect(ctx.noticeMail.build).toHaveBeenCalledWith(
      ctx.subscription,
      {
        kind: SubscriptionNoticeKind.TRIAL_ENDING,
        anchorAt: new Date('2026-11-30T21:00:00.000Z'),
        daysBefore: 3,
      },
      new Date('2026-11-28T08:00:00.000Z'),
    );
    expect(ctx.inbox.claim).toHaveBeenCalledWith(
      TX,
      expect.objectContaining({ id: 'event-1' }),
      BILLING_MAIL_QUEUE,
    );
    expect(ctx.notifications.enqueue.mock.calls).toEqual([
      ['notice-a', TX],
      ['notice-b', TX],
    ]);
  });

  it('a redelivered event queues nothing', async () => {
    const ctx = setup(false);

    await ctx.subscriber.onPaymentReceived(
      message('billing.payment-received', {
        subscriptionId: 'sub-1',
        paymentId: 'pay-1',
        complimentary: false,
        purpose: SubscriptionPaymentPurpose.PLAN,
      }),
    );

    expect(ctx.notifications.enqueue).not.toHaveBeenCalled();
  });

  it('sends the request emails with the requesting owner', async () => {
    const ctx = setup();

    await ctx.subscriber.onPaymentRequested(
      message(
        'billing.payment-requested',
        {
          subscriptionId: 'sub-1',
          paymentId: 'pay-1',
          purpose: SubscriptionPaymentPurpose.PLAN,
        },
        'user-1',
      ),
    );

    expect(ctx.paymentMail.requested).toHaveBeenCalledWith(PAYMENT, 'user-1');
    expect(ctx.notifications.enqueue).toHaveBeenCalledWith('requested', TX);
  });

  it('sends a «Сеть» request to the admin address with the requesting owner', async () => {
    const ctx = setup();

    await ctx.subscriber.onCustomPlanRequested(
      message(
        'billing.custom-plan-requested',
        { subscriptionId: 'sub-1', comment: '12 мастеров' },
        'user-1',
      ),
    );

    expect(ctx.customPlanMail.requested).toHaveBeenCalledWith(
      ctx.subscription,
      'user-1',
      '12 мастеров',
    );
    expect(ctx.notifications.enqueue.mock.calls).toEqual([['custom-plan', TX]]);
  });

  it('a redelivered «Сеть» request queues nothing', async () => {
    const ctx = setup(false);

    await ctx.subscriber.onCustomPlanRequested(
      message(
        'billing.custom-plan-requested',
        { subscriptionId: 'sub-1', comment: null },
        'user-1',
      ),
    );

    expect(ctx.notifications.enqueue).not.toHaveBeenCalled();
  });

  it('a complimentary extension sends no receipt', async () => {
    const ctx = setup();

    await ctx.subscriber.onPaymentReceived(
      message('billing.payment-received', {
        subscriptionId: 'sub-1',
        paymentId: 'pay-1',
        complimentary: true,
        purpose: SubscriptionPaymentPurpose.PLAN,
      }),
    );

    expect(ctx.paymentMail.received).not.toHaveBeenCalled();
    expect(ctx.inbox.claim).not.toHaveBeenCalled();
  });

  it('a failed build fails the job so the bus retries it', async () => {
    const ctx = setup();
    ctx.paymentMail.received.mockRejectedValue(new Error('db down'));

    await expect(
      ctx.subscriber.onPaymentReceived(
        message('billing.payment-received', {
          subscriptionId: 'sub-1',
          paymentId: 'pay-1',
          complimentary: false,
          purpose: SubscriptionPaymentPurpose.PLAN,
        }),
      ),
    ).rejects.toThrow('db down');
    expect(ctx.inbox.claim).not.toHaveBeenCalled();
  });
});
