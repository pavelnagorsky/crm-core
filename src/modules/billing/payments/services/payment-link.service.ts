import { HttpStatus, Injectable } from '@nestjs/common';
import {
  PaymentLink,
  Prisma,
  Subscription,
  SubscriptionEventType,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { PaginatedResult } from '../../../../shared/interfaces/paginated-result.interface.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { EventPayload } from '../../compute/event-payload.js';
import { LinkRevokeReason } from '../../enums/link-revoke-reason.enum.js';
import { BillingActor } from '../../interfaces/billing-actor.interface.js';
import { PageWindow } from '../../interfaces/page-window.interface.js';
import { PaymentLinkWithPayments } from '../../interfaces/payment-link-with-payments.interface.js';
import { HELD_MONEY_WHERE } from '../../rules/unresolved-money.rules.js';
import { SubscriptionEventService } from '../../subscriptions/services/subscription-event.service.js';

type Tx = Prisma.TransactionClient;

const WITH_PAYMENTS = {
  payments: {
    include: { transactions: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  },
} satisfies Prisma.PaymentLinkInclude;

const notRevokedWhere = (now: Date) =>
  ({
    revokedAt: null,
    expiresAt: { gt: now },
  }) satisfies Prisma.PaymentLinkWhereInput;

/** ACTIVE of `paymentLinkState` for queries. */
const workingWhere = (now: Date) =>
  ({
    ...notRevokedWhere(now),
    payments: {
      none: {
        OR: [
          { status: SubscriptionPaymentStatus.PAID },
          { transactions: { some: HELD_MONEY_WHERE } },
        ],
      },
    },
  }) satisfies Prisma.PaymentLinkWhereInput;

/** Owns PaymentLink. */
@Injectable()
export class PaymentLinkService {
  constructor(
    private readonly db: DatabaseService,
    private readonly events: SubscriptionEventService,
  ) {}

  async create(
    data: Prisma.PaymentLinkUncheckedCreateInput,
    actor: BillingActor,
    tx: Tx,
  ): Promise<PaymentLinkWithPayments> {
    const link = await tx.paymentLink.create({ data });
    await this.record(
      SubscriptionEventType.PAYMENT_LINK_CREATED,
      link,
      actor,
      tx,
    );
    return { ...link, payments: [] };
  }

  async find(id: string, tx: Tx = this.db): Promise<PaymentLinkWithPayments> {
    const link = await tx.paymentLink.findUnique({
      where: { id },
      include: WITH_PAYMENTS,
    });
    if (!link)
      throw new AppException(
        ErrorCode.PAYMENT_LINK_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return link;
  }

  findByToken(tokenHash: string): Promise<PaymentLinkWithPayments | null> {
    return this.db.paymentLink.findUnique({
      where: { tokenHash },
      include: WITH_PAYMENTS,
    });
  }

  /** Of the plan and of the AI one link works at a time. */
  findActive(
    brandId: string,
    purpose: SubscriptionPaymentPurpose,
    now: Date,
  ): Promise<PaymentLinkWithPayments | null> {
    return this.db.paymentLink.findFirst({
      where: { ...workingWhere(now), brandId, purpose },
      include: WITH_PAYMENTS,
      orderBy: { createdAt: 'desc' },
    });
  }

  /** The newest first. */
  async search(
    where: { brandId?: string },
    window: PageWindow,
  ): Promise<PaginatedResult<PaymentLinkWithPayments>> {
    const [items, totalItems] = await Promise.all([
      this.db.paymentLink.findMany({
        where,
        include: WITH_PAYMENTS,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...window,
      }),
      this.db.paymentLink.count({ where }),
    ]);
    return { items, totalItems };
  }

  /** The caller holds the lock of the subscription. */
  async revoke(
    link: PaymentLink,
    reason: LinkRevokeReason,
    actor: BillingActor,
    tx: Tx,
    now = new Date(),
  ): Promise<void> {
    await tx.paymentLink.update({
      where: { id: link.id },
      data: { revokedAt: now, revokeReason: reason },
    });
    await this.record(
      SubscriptionEventType.PAYMENT_LINK_REVOKED,
      link,
      actor,
      tx,
      reason,
    );
  }

  /** What the working links of this purpose offer is not on sale any more. */
  async revokeAll(
    { id }: Pick<Subscription, 'id'>,
    purpose: SubscriptionPaymentPurpose,
    reason: LinkRevokeReason,
    actor: BillingActor,
    tx: Tx,
    now = new Date(),
  ): Promise<void> {
    const links = await tx.paymentLink.findMany({
      where: {
        ...notRevokedWhere(now),
        subscriptionId: id,
        purpose,
        // One whose money is held too: returned, it would let the link work again.
        payments: { none: { status: SubscriptionPaymentStatus.PAID } },
      },
    });
    for (const link of links) await this.revoke(link, reason, actor, tx, now);
  }

  private async record(
    type: SubscriptionEventType,
    link: PaymentLink,
    actor: BillingActor,
    tx: Tx,
    revokeReason?: LinkRevokeReason,
  ): Promise<void> {
    await this.events.record(
      { id: link.subscriptionId, brandId: link.brandId },
      type,
      actor,
      { ...EventPayload.link(link), revokeReason },
      tx,
    );
  }
}
