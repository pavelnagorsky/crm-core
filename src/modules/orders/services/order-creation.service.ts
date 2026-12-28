import { BadRequestException, HttpStatus, Injectable } from '@nestjs/common';
import {
  BrandCounterKind,
  OrderItemType,
  OrderOperationType,
  Prisma,
} from '@prisma/client';
import { actionNow } from '../../../shared/time/action-clock.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { BrandCounterService } from '../../brand/counters/brand-counter.service.js';
import { orderInclude } from '../constants/order-include.constant.js';
import { CreateOrderDto } from '../dto/create-order.dto.js';
import { KeyedSale } from '../interfaces/keyed-sale.interface.js';
import { InventorySaleOptions } from '../../inventory/interfaces/inventory-sale-options.interface.js';
import { OrderOperationOutcome } from '../interfaces/order-operation-outcome.interface.js';
import { OrderWithItems } from '../interfaces/order-with-items.interface.js';
import {
  assertCertificatesOnlyTotal,
  withCertificatesInPriceChange,
} from '../rules/certificate-sale-total.rules.js';
import { saleRequestHash } from '../rules/sale-request-hash.js';
import { NESTED_PAYMENT_KEY_PREFIX } from '../../payments/constants/payment.constants.js';
import { OrderCreated, OrderItemsConfirmed } from '../events/order.events.js';
import { IdempotentOperation } from './idempotent-operation.service.js';
import { OrderEvents } from './order-events.service.js';
import { OrderFixedPriceSales } from './order-fixed-price-sales.service.js';
import { stockOptions } from '../rules/stock-options.rules.js';
import { OrderDraftService } from './order-draft.service.js';
import { OrderPaymentService } from './order-payment.service.js';
import { OrderPersistenceService } from './order-persistence.service.js';
import { OrderProductTransitionService } from './order-product-transition.service.js';
import { OrderProductPricingService } from './order-product-pricing.service.js';

@Injectable()
export class OrderCreationService {
  constructor(
    private readonly db: DatabaseService,
    private readonly drafts: OrderDraftService,
    private readonly persistence: OrderPersistenceService,
    private readonly transitions: OrderProductTransitionService,
    private readonly events: OrderEvents,
    private readonly orderPayments: OrderPaymentService,
    private readonly productPricing: OrderProductPricingService,
    private readonly fixedSales: OrderFixedPriceSales,
    private readonly idempotency: IdempotentOperation,
    private readonly counters: BrandCounterService,
  ) {}
  /**
   * `canAdjustStock`: the user may correct stock (inventory:write), so `adjustMissingStock`
   * of a sale confirmed at once receives what the stock lacks.
   */
  async create(
    locationId: string,
    dto: CreateOrderDto,
    actor: AuditActor,
    canOverridePrice = false,
    canAdjustStock = false,
  ): Promise<OrderWithItems> {
    if (dto.certificates?.length && !dto.confirmImmediately)
      throw new AppException(
        ErrorCode.CERTIFICATE_SALE_REQUIRES_CONFIRM,
        HttpStatus.BAD_REQUEST,
      );
    if (dto.abonements?.length && !dto.confirmImmediately)
      throw new AppException(
        ErrorCode.ABONEMENT_SALE_REQUIRES_CONFIRM,
        HttpStatus.BAD_REQUEST,
      );
    this.fixedSales.assertAbonementClient(dto.abonements, dto.clientId);
    if (dto.payment && !dto.confirmImmediately) {
      throw new BadRequestException(
        'payment is accepted only with confirmImmediately',
      );
    }
    if (dto.confirmImmediately) {
      return this.createAndConfirmProductSale(
        locationId,
        dto,
        actor,
        canOverridePrice,
        canAdjustStock,
      );
    }
    const { order } = await this.persistence.inTransaction(async (tx) => {
      const draft = await this.drafts.resolveDraft(
        locationId,
        dto,
        actor,
        undefined,
        tx,
        undefined,
        canOverridePrice,
      );
      const created = await tx.order.create({
        data: {
          locationId,
          number: await this.counters.nextForLocation(
            tx,
            locationId,
            BrandCounterKind.ORDER,
          ),
          bookingId: draft.bookingId,
          clientId: draft.clientId,
          clientName: draft.clientName,
          clientPhone: draft.clientPhone,
          currency: draft.location.currency,
          occurredAt: draft.occurredAt,
          createdAt: actionNow(),
          note: draft.note,
          promoCode: draft.promoCode,
          createdById: actor.id ?? null,
          createdByName: actor.name,
          ...draft.totals,
          items: { create: draft.items },
        },
        select: { id: true },
      });
      // The draft shows the price of now: promotions, the client discount, the promo code.
      await this.productPricing.repriceDrafts(
        tx,
        locationId,
        created.id,
        this.drafts.requestChoices(dto.items),
      );
      const order = await this.persistence.refreshTotals(
        tx,
        locationId,
        created.id,
        { incrementVersion: false },
      );
      await this.events.publish(tx, OrderCreated, {
        order,
        brandId: draft.location.brandId,
        data: { number: order.number },
        actor,
        audit: {
          eventType: AuditEvent.ORDER_CREATED,
          actionType: AuditActionType.CREATE,
          payload: this.createdPayload(order),
        },
      });
      return { order };
    });
    return order;
  }

  /** ORDER_CREATED: totals and the promo code of the sale. */
  private createdPayload(order: OrderWithItems): Record<string, unknown> {
    return {
      number: order.number,
      totalAmount: order.totalAmount.toFixed(2),
      currency: order.currency,
      promoCode: order.promoCode,
    };
  }

  private async createAndConfirmProductSale(
    locationId: string,
    dto: CreateOrderDto,
    actor: AuditActor,
    canOverridePrice: boolean,
    canAdjustStock: boolean,
  ): Promise<OrderWithItems> {
    const idempotencyKey = dto.idempotencyKey;
    if (!idempotencyKey) {
      throw new BadRequestException(
        'idempotencyKey is required for confirmed product sales',
      );
    }
    if (dto.expectedTotal == null)
      throw new AppException(
        ErrorCode.VALIDATION_ERROR,
        HttpStatus.BAD_REQUEST,
        { field: 'expectedTotal' },
      );
    const expectedTotal = new Prisma.Decimal(dto.expectedTotal);
    const requestHash = saleRequestHash(locationId, dto);
    const now = actionNow();
    const paymentRequest = dto.payment
      ? await this.orderPayments.prepareRequest(locationId, dto.payment, now)
      : null;
    return this.persistence.inTransaction((tx) =>
      this.idempotency.run(
        tx,
        {
          locationId,
          idempotencyKey,
          type: OrderOperationType.SALE,
          requestHash,
        },
        () =>
          this.sellInTransaction(tx, locationId, dto, actor, canOverridePrice, {
            idempotencyKey,
            requestHash,
            expectedTotal,
            paymentRequest,
            now,
            stock: stockOptions(dto.adjustMissingStock, canAdjustStock, actor),
          }),
        (replayTx, orderId) =>
          this.persistence.findInTransaction(replayTx, locationId, orderId),
      ),
    );
  }

  /** The sale itself, under the lock of its key: create, confirm, issue, publish, pay. */
  private async sellInTransaction(
    tx: Prisma.TransactionClient,
    locationId: string,
    dto: CreateOrderDto,
    actor: AuditActor,
    canOverridePrice: boolean,
    sale: KeyedSale,
  ): Promise<OrderOperationOutcome<OrderWithItems>> {
    const {
      idempotencyKey,
      requestHash,
      expectedTotal,
      paymentRequest,
      now,
      stock,
    } = sale;
    const draft = await this.drafts.resolveDraft(
      locationId,
      dto,
      actor,
      undefined,
      tx,
      {
        allowEmptyItems: !!dto.certificates?.length || !!dto.abonements?.length,
      },
      canOverridePrice,
    );
    const certificates = await this.fixedSales.certificates.resolve(
      locationId,
      dto.certificates ?? [],
      tx,
    );
    const abonements = await this.fixedSales.abonements.resolve(
      locationId,
      dto.abonements ?? [],
      tx,
    );
    // Lines with their own price: nothing of the pricing core touches them.
    const fixedLinesTotal = this.fixedSales.certificates
      .total(certificates)
      .plus(this.fixedSales.abonements.total(abonements));
    const number = await this.counters.nextForLocation(
      tx,
      locationId,
      BrandCounterKind.ORDER,
    );
    const order = await tx.order.create({
      data: {
        locationId,
        number,
        bookingId: null,
        clientId: draft.clientId,
        clientName: draft.clientName,
        clientPhone: draft.clientPhone,
        currency: draft.location.currency,
        occurredAt: draft.occurredAt,
        createdAt: actionNow(),
        note: draft.note,
        promoCode: draft.promoCode,
        idempotencyKey,
        createdById: actor.id ?? null,
        createdByName: actor.name,
        ...draft.totals,
        items: {
          create: [
            ...draft.items,
            ...this.fixedSales.certificates.orderItems(
              locationId,
              certificates,
              draft.occurredAt,
            ),
            ...this.fixedSales.abonements.orderItems(
              locationId,
              abonements,
              draft.occurredAt,
            ),
          ],
        },
      },
      include: orderInclude,
    });
    const sold = await this.confirmSale(
      tx,
      order,
      expectedTotal,
      fixedLinesTotal,
      dto,
      stock,
    );
    await this.fixedSales.certificates.issue(
      tx,
      sold,
      draft.location,
      certificates,
      actor,
    );
    await this.fixedSales.abonements.issue(
      tx,
      sold,
      draft.location,
      abonements,
      actor,
    );
    await this.events.publish(tx, OrderCreated, {
      order: sold,
      brandId: draft.location.brandId,
      data: { number: sold.number },
      actor,
      audit: {
        eventType: AuditEvent.ORDER_CREATED,
        actionType: AuditActionType.CREATE,
        payload: this.createdPayload(sold),
      },
    });
    // Created confirmed: its lines are sold now (the history entry is ORDER_CREATED).
    await this.events.publish(tx, OrderItemsConfirmed, {
      order: sold,
      brandId: draft.location.brandId,
      actor,
    });
    const payment = paymentRequest
      ? await this.orderPayments.recordInLockedSale(
          tx,
          sold,
          paymentRequest,
          NESTED_PAYMENT_KEY_PREFIX.SALE + idempotencyKey,
          requestHash,
          actor,
          now,
        )
      : null;
    return {
      value: sold,
      orderId: sold.id,
      ref: { paymentOperationId: payment?.operation.id ?? null },
    };
  }

  /**
   * Confirms the product lines of a new sale at fresh prices; the certificate and abonement
   * lines are confirmed already. `expectedTotal` covers all of them: the products must add up
   * to it minus `fixedLinesTotal` (certificates and abonements), otherwise 409 PRICE_CHANGED with the totals of the whole sale.
   */
  private async confirmSale(
    tx: Prisma.TransactionClient,
    order: OrderWithItems,
    expectedTotal: Prisma.Decimal,
    fixedLinesTotal: Prisma.Decimal,
    dto: CreateOrderDto,
    stock: InventorySaleOptions,
  ): Promise<OrderWithItems> {
    const productIds = order.items
      .filter((item) => item.type === OrderItemType.PRODUCT)
      .map((item) => item.id);
    if (!productIds.length) {
      assertCertificatesOnlyTotal(expectedTotal, fixedLinesTotal);
      return this.persistence.refreshTotals(tx, order.locationId, order.id);
    }
    try {
      const transition =
        await this.transitions.confirmProductItemsInTransaction(
          tx,
          order,
          productIds,
          {
            expectedTotal: expectedTotal.minus(fixedLinesTotal),
            ...this.drafts.requestChoices(dto.items),
            saleAt: order.occurredAt,
          },
          order.occurredAt,
          stock,
        );
      return transition.order;
    } catch (error) {
      throw withCertificatesInPriceChange(error, fixedLinesTotal);
    }
  }
}
