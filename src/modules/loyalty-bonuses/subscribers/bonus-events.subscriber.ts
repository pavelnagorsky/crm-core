import { Injectable } from '@nestjs/common';
import { actionNow } from '../../../shared/time/action-clock.js';
import { BOOKING_STATE_EVENTS } from '../../bookings/events/booking.events.js';
import { ClientReferralPending } from '../../clients/events/client.events.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { AbonementRefunded } from '../../loyalty-abonements/events/abonement.events.js';
import { CertificateVoided } from '../../loyalty/events/loyalty.events.js';
import {
  OrderCreated,
  OrderDeleted,
  OrderItemsConfirmed,
  OrderItemsReturned,
  OrderUpdated,
  OrderVoided,
} from '../../orders/events/order.events.js';
import {
  PaymentRecorded,
  PaymentRefunded,
  PaymentReplaced,
  PaymentVoided,
} from '../../payments/events/payment.events.js';
import { LOYALTY_BONUSES_EVENTS_QUEUE } from '../constants/loyalty-bonuses.constants.js';
import { BonusProgramUpdated } from '../events/bonus.events.js';
import { PurchaseSyncContext } from '../interfaces/purchase-sync-context.interface.js';
import { BonusLevelRecountService } from '../services/bonus-level-recount.service.js';
import { PurchaseSyncService } from '../services/purchase-sync.service.js';

/**
 * Every event the bonuses react to (docs/loyalty-stage2-api.md, sections 3 and 16). Visit, order,
 * payment, certificate void and abonement refund events pass only keys: `syncPurchase` brings the
 * purchase to the visit or sale as it is now, so a repeated or reordered event converges.
 */
@Injectable()
@DomainEventSubscriber(LOYALTY_BONUSES_EVENTS_QUEUE)
export class BonusEventsSubscriber {
  constructor(
    private readonly recount: BonusLevelRecountService,
    private readonly purchases: PurchaseSyncService,
  ) {}

  /** A switch-on, new thresholds or a new «Учитывать покупки с» raise clients by their sum. */
  @OnDomainEvent(BonusProgramUpdated)
  async onProgramUpdated(
    event: DomainEventMessage<{
      enabledChanged: boolean;
      levelsChanged: boolean;
      notifyLevelUp: boolean;
    }>,
  ): Promise<void> {
    if (!event.brandId) return;
    if (!event.data.enabledChanged && !event.data.levelsChanged) return;
    await this.recount.recount({
      brandId: event.brandId,
      notify: event.data.notifyLevelUp,
      actor: event.actor,
      now: actionNow(),
    });
  }

  @OnDomainEvent(...BOOKING_STATE_EVENTS)
  async onBooking(event: DomainEventMessage<{ bookingId: string }>): Promise<void> {
    const context = contextOf(event);
    if (context) await this.purchases.sync({ bookingId: event.data.bookingId }, context);
  }

  @OnDomainEvent(
    OrderCreated,
    OrderUpdated,
    OrderDeleted,
    OrderVoided,
    OrderItemsConfirmed,
    OrderItemsReturned,
    PaymentRecorded,
    PaymentReplaced,
    PaymentVoided,
    PaymentRefunded,
  )
  async onOrder(event: DomainEventMessage<{ orderId: string }>): Promise<void> {
    const context = contextOf(event);
    if (context) await this.purchases.sync({ orderId: event.data.orderId }, context);
  }

  /** A pending referral reward: the client's first completed visit may already be synced without it. */
  @OnDomainEvent(ClientReferralPending)
  async onReferralPending(event: DomainEventMessage<{ clientId: string }>): Promise<void> {
    const context = contextOf(event);
    if (context) await this.purchases.syncFirstVisit(event.data.clientId, context);
  }

  /** A certificate voided with money back or an abonement refunded: the bonuses of its sale. */
  @OnDomainEvent(CertificateVoided, AbonementRefunded)
  async onSoldAccount(event: DomainEventMessage<{ accountId: string }>): Promise<void> {
    const context = contextOf(event);
    if (context) await this.purchases.syncSoldAccount(event.data.accountId, context);
  }
}

function contextOf(event: DomainEventMessage): PurchaseSyncContext | null {
  return event.brandId
    ? { brandId: event.brandId, actor: event.actor, now: actionNow() }
    : null;
}
