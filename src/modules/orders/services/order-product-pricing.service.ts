import { HttpStatus, Injectable } from '@nestjs/common';
import {
  OrderItemStatus,
  OrderItemType,
  OrderStatus,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { actionNow } from '../../../shared/time/action-clock.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BookingVisitsService } from '../../bookings/visits/services/booking-visits.service.js';
import { PromoCodeResultDto } from '../../pricing/dto/promo-code-result.dto.js';
import { LineDiscountChoice } from '../../pricing/engine/interfaces/line-discount-choice.interface.js';
import { PricingMode } from '../../pricing/enums/pricing-mode.enum.js';
import { QuoteSubjectKind } from '../../pricing/enums/quote-subject-kind.enum.js';
import { ProductPriceQuote } from '../../pricing/interfaces/product-price-quote.interface.js';
import { PromotionNotApplicable } from '../../pricing/interfaces/promotion-not-applicable.interface.js';
import { QuoteSubject } from '../../pricing/interfaces/quote-subject.interface.js';
import { PricingFacade } from '../../pricing/pricing.facade.js';
import { PricingSession } from '../../pricing/session/pricing-session.js';
import { OrderWithItems } from '../interfaces/order-with-items.interface.js';
import { ProductPricingLineInput } from '../interfaces/product-pricing-line-input.interface.js';
import { ProductPricingScope } from '../interfaces/product-pricing-scope.interface.js';
import { DraftRepricingOptions } from '../interfaces/draft-repricing-options.interface.js';
import { RepricedDrafts } from '../interfaces/repriced-drafts.interface.js';
import { ProductPriceData } from '../interfaces/product-price-data.interface.js';
import {
  confirmedProductListTotal,
  productPriceData,
  sameProductPrice,
  storedChoice,
} from '../rules/order-product-price.rules.js';
import { OrderPersistenceService } from './order-persistence.service.js';

type OrderLine = OrderWithItems['items'][number];

/**
 * Prices of the product lines of orders (docs/pricing-stage7-api.md): the context of a line
 * (visit or sale), the pricing core, the draft lines stored again on every write that touches
 * them, and the fresh pricing of a confirmation.
 */
@Injectable()
export class OrderProductPricingService {
  constructor(
    private readonly pricing: PricingFacade,
    private readonly visits: BookingVisitsService,
    private readonly persistence: OrderPersistenceService,
    private readonly db: DatabaseService,
  ) {}

  /**
   * Context of the product lines of an order: the visit of a visit order, otherwise the sale
   * (its client and promo code, sold now unless `sale.at` says otherwise).
   */
  async scopeOfOrder(
    order: OrderWithItems,
    locationId: string,
    sale: {
      at?: Date;
      clientId?: string | null;
      promoCode?: string | null;
    } = {},
  ): Promise<ProductPricingScope> {
    const base = {
      locationId,
      orderId: order.id,
      confirmedListTotal: confirmedProductListTotal(order.items),
    };
    if (order.bookingId) {
      const facts = await this.visits.pricingFacts(locationId, order.bookingId);
      if (facts)
        return {
          ...base,
          visit: {
            bookingId: facts.bookingId,
            startAt: facts.startAt,
            channel: facts.channel,
            clientId: facts.clientId,
            promoCode: facts.promoCode,
            servicesListTotal: facts.servicesListTotal,
          },
          sale: null,
        };
    }
    return {
      ...base,
      visit: null,
      sale: {
        at: sale.at ?? actionNow(),
        clientId: sale.clientId === undefined ? order.clientId : sale.clientId,
        promoCode:
          sale.promoCode === undefined ? order.promoCode : sale.promoCode,
      },
    };
  }

  /**
   * Locks the limited promotions of the location before the order (and the booking) of a
   * confirmation: see PricingFacade.lockLimits for the lock order.
   */
  lockLimits(locationId: string): Promise<void> {
    return this.pricing.lockLimits(locationId);
  }

  /**
   * The draft product lines of a visit order priced in a visit the caller is about to write
   * (a booking edit: new start, client or promo code; `pricing` prices that visit), with their
   * stored picks. Nothing is stored. Null without an active visit order with sellable drafts.
   */
  async quoteVisitDrafts(
    pricing: PricingSession,
    locationId: string,
    bookingId: string,
    servicesListTotal: Prisma.Decimal,
  ): Promise<ProductPriceQuote | null> {
    const order = await this.persistence.inTransaction(() =>
      this.persistence.findForBookingInTransaction(locationId, bookingId),
    );
    if (!order || order.status !== OrderStatus.ACTIVE) return null;
    const book = await pricing.book();
    const drafts = order.items.filter(
      (item) =>
        item.type === OrderItemType.PRODUCT &&
        item.status === OrderItemStatus.DRAFT &&
        item.productLocationId !== null &&
        book.hasProduct(item.productLocationId),
    );
    if (drafts.length === 0) return null;
    return this.quote(
      pricing,
      drafts.map((item) => this.lineInput(item, storedChoice(item))),
      servicesListTotal.plus(confirmedProductListTotal(order.items)),
    );
  }

  /**
   * The subject of the product lines of the scope: its visit (the booking of a visit order, or
   * the one being made) or its sale.
   */
  subjectOf(scope: ProductPricingScope): QuoteSubject {
    if (scope.visit)
      return {
        kind: QuoteSubjectKind.VISIT,
        channel: scope.visit.channel,
        visitStartAt: scope.visit.startAt,
        clientId: scope.visit.clientId,
        promoCode: scope.visit.promoCode,
        bookingId: scope.visit.bookingId,
      };
    const sale = scope.sale!;
    return {
      kind: QuoteSubjectKind.SALE,
      orderId: scope.orderId,
      clientId: sale.clientId,
      promoCode: sale.promoCode,
      at: sale.at,
    };
  }

  /** Σ list prices the product lines of the scope join: its services and confirmed products. */
  otherListTotal(scope: ProductPricingScope): Prisma.Decimal {
    return (scope.visit?.servicesListTotal ?? MoneyUtils.decimal(0)).plus(
      scope.confirmedListTotal,
    );
  }

  /** Product lines priced together for the subject of `pricing`, with their picks. */
  quote(
    pricing: PricingSession,
    lines: readonly ProductPricingLineInput[],
    otherListTotal: Prisma.Decimal,
  ): Promise<ProductPriceQuote> {
    const choice: Record<number, LineDiscountChoice> = {};
    lines.forEach((line, index) => {
      if (line.choice) choice[index] = line.choice;
    });
    return pricing.quoteProducts({
      lines: lines.map((line) => ({
        productLocationId: line.productLocationId,
        quantity: line.quantity,
        customUnitPrice: line.customUnitPrice,
        sellerStaffId: line.sellerStaffId,
      })),
      choice,
      otherListTotal,
    });
  }

  /**
   * Prices every draft product line of the order again and stores what changed: money,
   * choice and layers. A line keeps its stored choice (a pick that stopped applying gives the
   * best discount) unless `explicit` (by product id; drafts have one line per product) sends
   * a new one, which must apply (409 PROMOTION_NOT_APPLICABLE with the request index from
   * `lineIndexOf`, also by product id). Lines whose product
   * is no longer sold keep their stored price: confirming them fails anyway. Totals are not
   * refreshed: the caller does that once after all of its writes.
   */
  async repriceDrafts(
    locationId: string,
    orderId: string,
    options: DraftRepricingOptions = {},
  ): Promise<RepricedDrafts> {
    requireTransaction();
    const order =
      options.order ??
      (await this.persistence.findInTransaction(locationId, orderId));
    const unchanged: RepricedDrafts = {
      order,
      after: order,
      quote: null,
      lines: [],
      repricedIds: [],
    };
    const products = order.items.filter(
      (item) =>
        item.type === OrderItemType.PRODUCT &&
        item.status === OrderItemStatus.DRAFT,
    );
    if (products.length === 0) return unchanged;
    const mode = options.mode ?? PricingMode.PREVIEW;
    const pricing = this.pricing.open(
      locationId,
      mode,
      null,
      mode === PricingMode.STORE,
    );
    const book = await pricing.book();
    const drafts = products.filter(
      (item) =>
        item.productLocationId !== null &&
        book.hasProduct(item.productLocationId),
    );
    if (drafts.length === 0) return unchanged;
    const scope = await this.scopeOfOrder(order, locationId, {
      at: options.saleAt,
    });
    const inputs = drafts.map((item) =>
      this.lineInput(
        item,
        options.explicit?.has(item.catalogItemId!)
          ? options.explicit.get(item.catalogItemId!)!
          : storedChoice(item),
      ),
    );
    // Only a confirmation (STORE) locks the limited promotions: drafts are no use.
    const quote = await this.withRequestIndex(
      () =>
        this.quote(
          pricing.forSubject(this.subjectOf(scope)),
          inputs,
          this.otherListTotal(scope),
        ),
      drafts,
      options.lineIndexOf,
    );
    const changed = new Map<string, ProductPriceData>();
    for (const [index, item] of drafts.entries()) {
      const data = productPriceData(quote.lines[index], inputs[index].choice);
      if (!sameProductPrice(item, data)) changed.set(item.id, data);
    }
    const repricedIds = [...changed.keys()];
    if (repricedIds.length > 0) {
      await this.db.orderItemPriceAdjustment.deleteMany({
        where: { orderItemId: { in: repricedIds } },
      });
      await this.db.orderItemPriceAdjustment.createMany({
        data: [...changed].flatMap(([orderItemId, data]) =>
          data.adjustments.map((layer) => ({ ...layer, orderItemId })),
        ),
      });
      for (const [id, data] of changed)
        await this.db.orderItem.update({ where: { id }, data: data.fields });
    }
    return {
      order,
      // Money and choice of the repriced lines; their layers are not part of the copy.
      after: {
        ...order,
        items: order.items.map((item) =>
          changed.has(item.id)
            ? { ...item, ...changed.get(item.id)!.fields }
            : item,
        ),
      },
      quote,
      lines: drafts.map((item, index) => ({ item, price: quote.lines[index] })),
      repricedIds,
    };
  }

  /**
   * Prices the draft lines of an order with fresh data under the locks of the limited
   * promotions (the caller's transaction) and stores them; the confirmed ones must add up to
   * `expectedTotal`, else 409 PRICE_CHANGED and everything rolls back. Returns the order with
   * the new prices and the ids of confirmed lines whose total differs from the draft.
   */
  async priceForConfirmation(
    order: OrderWithItems,
    confirmedIds: readonly string[],
    expectedTotal: Prisma.Decimal,
    options: Omit<DraftRepricingOptions, 'mode' | 'order'> = {},
  ): Promise<{ order: OrderWithItems; repricedItemIds: string[] }> {
    const storedTotals = new Map(
      order.items.map((item) => [item.id, item.lineTotal]),
    );
    const repriced = await this.repriceDrafts(order.locationId, order.id, {
      ...options,
      order,
      mode: PricingMode.STORE,
    });
    const targets = new Set(confirmedIds);
    const confirmed = repriced.lines.filter(({ item }) => targets.has(item.id));
    const total = confirmed.reduce(
      (sum, { price }) => sum.plus(price.lineTotal),
      MoneyUtils.decimal(0),
    );
    if (!total.equals(expectedTotal))
      throw new AppException(ErrorCode.PRICE_CHANGED, HttpStatus.CONFLICT, {
        expectedTotal: MoneyUtils.format(expectedTotal),
        total: MoneyUtils.format(total),
        products: confirmed.map(({ item, price }) => ({
          orderItemId: item.id,
          productId: item.catalogItemId,
          title: item.title,
          quantity: item.quantity.toFixed(3),
          listLineTotal: MoneyUtils.format(price.listLineTotal),
          discountTotal: MoneyUtils.format(price.discountTotal),
          lineTotal: MoneyUtils.format(price.lineTotal),
        })),
        promoCode: PromoCodeResultDto.fromResult(repriced.quote?.promoCode),
      });
    return {
      order: repriced.after,
      repricedItemIds: confirmed
        .filter(
          ({ item, price }) =>
            !storedTotals.get(item.id)?.equals(price.lineTotal),
        )
        .map(({ item }) => item.id),
    };
  }

  /** Request line of a stored draft line. */
  lineInput(
    item: OrderLine,
    choice: LineDiscountChoice | null,
  ): ProductPricingLineInput {
    return {
      productLocationId: item.productLocationId!,
      productId: item.catalogItemId!,
      quantity: item.quantity,
      customUnitPrice: item.customUnitPrice,
      sellerStaffId: item.sellerStaffId,
      choice,
    };
  }

  /** PROMOTION_NOT_APPLICABLE of a line names its index in the request, not in the quote. */
  private async withRequestIndex<T>(
    operation: () => Promise<T>,
    drafts: readonly OrderLine[],
    lineIndexOf?: ReadonlyMap<string, number>,
  ): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (
        error instanceof AppException &&
        error.errorCode === ErrorCode.PROMOTION_NOT_APPLICABLE.code &&
        lineIndexOf
      ) {
        const payload = error.payload as PromotionNotApplicable;
        const item = drafts[payload.lineIndex];
        const lineIndex = item
          ? lineIndexOf.get(item.catalogItemId!)
          : undefined;
        if (lineIndex !== undefined)
          throw new AppException(
            ErrorCode.PROMOTION_NOT_APPLICABLE,
            HttpStatus.CONFLICT,
            { ...payload, lineIndex },
          );
      }
      throw error;
    }
  }
}
