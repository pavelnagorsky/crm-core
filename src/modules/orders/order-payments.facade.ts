import { Injectable } from '@nestjs/common';
import { OrderItem, OrderItemType } from '@prisma/client';
import { LoyaltyFacade } from '../loyalty/loyalty.facade.js';
import { AuditActor } from '../audit/interfaces/audit-actor.interface.js';
import { PaymentInputDto } from '../payments/dto/payment-input.dto.js';
import { RefundInputDto } from '../payments/dto/refund-input.dto.js';
import { VoidPaymentOperationDto } from '../payments/dto/void-payment-operation.dto.js';
import { RefundSplitPreview } from '../payments/interfaces/refund-split-preview.interface.js';
import { PaymentsFacade } from '../payments/payments.facade.js';
import { CertificatePaymentTargetRef } from './interfaces/certificate-payment-target-ref.interface.js';
import { CertificatePaymentTarget } from './interfaces/certificate-payment-target.interface.js';
import { OrderPaymentView } from './interfaces/order-payment-view.interface.js';
import { OrderWithItems } from './interfaces/order-with-items.interface.js';
import { VisitPaymentUndo } from './interfaces/visit-payment-undo.interface.js';
import { OrderCertificateTargetService } from './services/order-certificate-target.service.js';
import { OrderPaymentCorrectionService } from './services/order-payment-correction.service.js';
import { OrderPaymentTrackingService } from './services/order-payment-tracking.service.js';
import { OrderPaymentService } from './services/order-payment.service.js';

/**
 * Money of orders: payments of sales, refunds, voids, the undo of a visit payment and the
 * payment reads of order responses. Audit entries are published after commit.
 */
@Injectable()
export class OrderPaymentsFacade {
  constructor(
    private readonly orderPayments: OrderPaymentService,
    private readonly corrections: OrderPaymentCorrectionService,
    private readonly tracking: OrderPaymentTrackingService,
    private readonly payments: PaymentsFacade,
    private readonly loyalty: LoyaltyFacade,
    private readonly certificateTargets: OrderCertificateTargetService,
  ) {}

  /**
   * What a certificate may pay in an order or a visit and its client, for the certificate
   * lookup. 404 for an unknown order or booking.
   */
  certificateTarget(
    locationId: string,
    ref: CertificatePaymentTargetRef,
  ): Promise<CertificatePaymentTarget> {
    return this.certificateTargets.find(locationId, ref);
  }

  /**
   * Payment of each order for `OrderResponseDto.payment`, keyed by order id: the active
   * journal and payment tracking (a visit order by the start of its visit, a sale by its date),
   * with the certificates and abonements its CERTIFICATE and ABONEMENT lines sold.
   */
  async paymentViews(
    locationId: string,
    orders: readonly (Pick<
      OrderWithItems,
      'id' | 'bookingId' | 'occurredAt'
    > & {
      items: readonly Pick<OrderItem, 'id' | 'type'>[];
    })[],
  ): Promise<Map<string, OrderPaymentView>> {
    const certificateItemIds = orders.flatMap((order) =>
      order.items.flatMap((item) =>
        item.type === OrderItemType.CERTIFICATE ? [item.id] : [],
      ),
    );
    const abonementItemIds = orders.flatMap((order) =>
      order.items.flatMap((item) =>
        item.type === OrderItemType.ABONEMENT ? [item.id] : [],
      ),
    );
    const [totals, tracked, certificates, abonements] = await Promise.all([
      this.payments.totalsByOrders(orders.map((order) => order.id)),
      this.tracking.trackedByOrder(locationId, orders),
      this.loyalty.soldCertificates(certificateItemIds),
      this.loyalty.soldAbonements(abonementItemIds),
    ]);
    return new Map(
      orders.map((order) => [
        order.id,
        {
          totals: totals.get(order.id) ?? null,
          tracked: tracked.get(order.id)!,
          certificates: new Map(
            order.items.flatMap((item) => {
              const certificate = certificates.get(item.id);
              return certificate ? [[item.id, certificate] as const] : [];
            }),
          ),
          abonements: new Map(
            order.items.flatMap((item) => {
              const abonement = abonements.get(item.id);
              return abonement ? [[item.id, abonement] as const] : [];
            }),
          ),
        },
      ]),
    );
  }

  /** Records or replaces the payment of a sale. */
  async recordPayment(
    locationId: string,
    orderId: string,
    dto: PaymentInputDto,
    actor: AuditActor,
  ): Promise<string> {
    const { operationId } = await this.orderPayments.recordSalePayment(
      locationId,
      orderId,
      dto,
      actor,
    );
    return operationId;
  }

  /** How a refund of `amount` would go back now; 404 for an order of another location. */
  refundSplit(
    locationId: string,
    orderId: string,
    amount: string,
  ): Promise<RefundSplitPreview> {
    return this.orderPayments.refundSplit(locationId, orderId, amount);
  }

  /** Gives money back; works for visit orders too. */
  async refund(
    locationId: string,
    orderId: string,
    dto: RefundInputDto,
    actor: AuditActor,
  ): Promise<string> {
    const { operationId } = await this.orderPayments.refund(
      locationId,
      orderId,
      dto,
      actor,
    );
    return operationId;
  }

  /** Voids a mistaken journal operation; voiding it again changes nothing. */
  async voidPaymentOperation(
    locationId: string,
    orderId: string,
    operationId: string,
    dto: VoidPaymentOperationDto,
    actor: AuditActor,
  ): Promise<void> {
    await this.corrections.voidOperation(
      locationId,
      orderId,
      operationId,
      dto,
      actor,
    );
  }

  /** Undo of a first visit payment by its author. */
  async undoVisitPayment(undo: VisitPaymentUndo): Promise<void> {
    await this.corrections.undoVisitPayment(undo);
  }
}
