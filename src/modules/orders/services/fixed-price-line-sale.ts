import { HttpStatus } from '@nestjs/common';
import { OrderItemStatus, Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { FixedPriceLineIssue } from '../interfaces/fixed-price-line-issue.interface.js';
import { FixedPriceLinePolicy } from '../interfaces/fixed-price-line-policy.interface.js';
import { FixedPriceLineRequest } from '../interfaces/fixed-price-line-request.interface.js';
import { OrderWithItems } from '../interfaces/order-with-items.interface.js';
import { ResolvedFixedPriceLine } from '../interfaces/resolved-fixed-price-line.interface.js';

/**
 * Lines of a sale with their own price (certificates, abonements): the line costs the
 * template price, takes no promotion, discount or custom price and is not priced by the
 * pricing core. It is confirmed with the sale and issues its account in the same
 * transaction; the seller's commission comes from the payroll subscriber.
 */
export class FixedPriceLineSale<
  TRequest extends FixedPriceLineRequest,
  TTerms,
> {
  constructor(
    private readonly staff: StaffService,
    private readonly policy: FixedPriceLinePolicy<TRequest, TTerms>,
  ) {}

  /** The lines of a request with their terms and sellers; 400 ORDER_SELLER_INVALID. */
  async resolve(
    locationId: string,
    items: readonly TRequest[],
    tx?: Prisma.TransactionClient,
  ): Promise<ResolvedFixedPriceLine<TTerms>[]> {
    if (!items.length) return [];
    const sellerIds = [
      ...new Set(
        items.flatMap((item) =>
          item.sellerStaffId ? [item.sellerStaffId] : [],
        ),
      ),
    ];
    const sellers = await this.staff.resolveForProductSale(
      locationId,
      sellerIds,
      tx,
    );
    if (sellers.length !== sellerIds.length)
      throw new AppException(
        ErrorCode.ORDER_SELLER_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    const sellerById = new Map(sellers.map((seller) => [seller.id, seller]));
    const lines: ResolvedFixedPriceLine<TTerms>[] = [];
    for (const item of items) {
      const seller = item.sellerStaffId
        ? sellerById.get(item.sellerStaffId)!
        : null;
      lines.push({
        terms: await this.policy.resolveTerms(locationId, item, tx),
        sellerStaffId: seller?.id ?? null,
        sellerName: seller?.name ?? null,
      });
    }
    return lines;
  }

  /** Σ of the line prices. */
  total(lines: readonly ResolvedFixedPriceLine<TTerms>[]): Prisma.Decimal {
    return lines.reduce(
      (sum, line) => sum.plus(this.policy.price(line.terms)),
      MoneyUtils.decimal(0),
    );
  }

  /** Confirmed lines of a sale at `occurredAt`: every price is the template price. */
  orderItems(
    locationId: string,
    lines: readonly ResolvedFixedPriceLine<TTerms>[],
    occurredAt: Date,
  ): Prisma.OrderItemUncheckedCreateWithoutOrderInput[] {
    return lines.map((line) => {
      const price = this.policy.price(line.terms);
      return {
        type: this.policy.type,
        locationId,
        status: OrderItemStatus.CONFIRMED,
        catalogItemId: this.policy.templateId(line.terms),
        title: this.policy.name(line.terms),
        quantity: 1,
        baseUnitPrice: price,
        listUnitPrice: price,
        customUnitPrice: null,
        unitPrice: price,
        lineSubtotal: price,
        discountTotal: 0,
        lineTotal: price,
        sellerStaffId: line.sellerStaffId,
        sellerName: line.sellerName,
        confirmedAt: occurredAt,
        occurredAt,
      };
    });
  }

  /**
   * Issues the account of each line of its type of a sale just created in this transaction
   * from the `lines` it was created from. Lines created together have no order of their
   * own: each takes a resolved line with its template, price and seller (equal ones are
   * interchangeable).
   */
  async issue(
    tx: Prisma.TransactionClient,
    order: OrderWithItems,
    location: FixedPriceLineIssue<TTerms>['location'],
    lines: readonly ResolvedFixedPriceLine<TTerms>[],
    actor: AuditActor,
  ): Promise<void> {
    const items = order.items.filter((item) => item.type === this.policy.type);
    if (!items.length) return;
    this.policy.assertIssuable?.(order);
    const unused = [...lines];
    for (const item of items) {
      const index = unused.findIndex(
        (line) =>
          this.policy.templateId(line.terms) === item.catalogItemId &&
          this.policy.price(line.terms).equals(item.lineTotal) &&
          line.sellerStaffId === item.sellerStaffId,
      );
      if (index < 0)
        throw new Error(`No ${this.policy.type} terms for order item ${item.id}`);
      const [line] = unused.splice(index, 1);
      await this.policy.issue(tx, {
        order,
        location,
        terms: line.terms,
        orderItemId: item.id,
        sellerStaffId: item.sellerStaffId,
        actor,
      });
    }
  }
}
