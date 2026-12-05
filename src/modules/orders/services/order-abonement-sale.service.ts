import { HttpStatus, Injectable } from '@nestjs/common';
import {
  Location,
  OrderItemStatus,
  OrderItemType,
  Prisma,
} from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { StaffEarningsService } from '../../payroll/earnings/services/staff-earnings.service.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { OrderAbonementItemDto } from '../dto/order-abonement-item.dto.js';
import { OrderWithItems } from '../interfaces/order-with-items.interface.js';
import { ResolvedAbonementLine } from '../interfaces/resolved-abonement-line.interface.js';

/**
 * Abonements sold in a sale (docs/loyalty-stage3-api.md, section 3): an ABONEMENT line costs
 * the template price, takes no promotion, discount or custom price and is not priced by the
 * pricing core. The line is confirmed with the sale and issues its abonement in the same
 * transaction, with the seller's commission.
 */
@Injectable()
export class OrderAbonementSaleService {
  constructor(
    private readonly loyalty: LoyaltyFacade,
    private readonly staff: StaffService,
    private readonly earnings: StaffEarningsService,
  ) {}

  /**
   * An abonement sale needs the client (400 ABONEMENT_REQUIRES_CLIENT): the abonement is
   * personal.
   */
  assertClient(
    items: readonly OrderAbonementItemDto[] | undefined,
    clientId: string | null | undefined,
  ): void {
    if (items?.length && !clientId)
      throw new AppException(
        ErrorCode.ABONEMENT_REQUIRES_CLIENT,
        HttpStatus.BAD_REQUEST,
      );
  }

  /**
   * The abonements of a request with their templates and sellers. 409
   * ABONEMENT_TEMPLATE_NOT_ON_SALE, 404 for an unknown template, 400 ORDER_SELLER_INVALID.
   */
  async resolve(
    locationId: string,
    items: readonly OrderAbonementItemDto[],
    tx?: Prisma.TransactionClient,
  ): Promise<ResolvedAbonementLine[]> {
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
    const lines: ResolvedAbonementLine[] = [];
    for (const item of items) {
      const seller = item.sellerStaffId
        ? sellerById.get(item.sellerStaffId)!
        : null;
      lines.push({
        terms: await this.loyalty.resolveAbonementTemplateForSale(
          locationId,
          item.templateId,
          tx,
        ),
        sellerStaffId: seller?.id ?? null,
        sellerName: seller?.name ?? null,
      });
    }
    return lines;
  }

  /** Σ of the template prices. */
  total(lines: readonly ResolvedAbonementLine[]): Prisma.Decimal {
    return lines.reduce(
      (sum, line) => sum.plus(line.terms.price),
      MoneyUtils.decimal(0),
    );
  }

  /** Confirmed ABONEMENT lines of a sale at `occurredAt`: every price is the template price. */
  orderItems(
    lines: readonly ResolvedAbonementLine[],
    occurredAt: Date,
  ): Prisma.OrderItemUncheckedCreateWithoutOrderInput[] {
    return lines.map((line) => ({
      type: OrderItemType.ABONEMENT,
      status: OrderItemStatus.CONFIRMED,
      catalogItemId: line.terms.templateId,
      title: line.terms.name,
      quantity: 1,
      baseUnitPrice: line.terms.price,
      listUnitPrice: line.terms.price,
      customUnitPrice: null,
      unitPrice: line.terms.price,
      lineSubtotal: line.terms.price,
      discountTotal: 0,
      lineTotal: line.terms.price,
      sellerStaffId: line.sellerStaffId,
      sellerName: line.sellerName,
      confirmedAt: occurredAt,
      occurredAt,
    }));
  }

  /**
   * Issues the abonement of each ABONEMENT line of a sale just created in this transaction,
   * from the `lines` it was created from, with the seller's commission
   * (docs/loyalty-stage3-api.md, section 4). Lines created together have no order of their
   * own: each takes a resolved line with its template, price and seller (equal ones are
   * interchangeable). The revenue does not wait for a payment mark.
   */
  async issue(
    tx: Prisma.TransactionClient,
    order: OrderWithItems,
    location: Pick<Location, 'id' | 'brandId' | 'timezone'>,
    lines: readonly ResolvedAbonementLine[],
    actor: AuditActor,
  ): Promise<void> {
    const items = order.items.filter(
      (item) => item.type === OrderItemType.ABONEMENT,
    );
    if (!items.length) return;
    // Checked before the sale is created; a sale that lost its client is a bug, not input.
    if (!order.clientId)
      throw new AppException(
        ErrorCode.ABONEMENT_REQUIRES_CLIENT,
        HttpStatus.BAD_REQUEST,
      );
    const unused = [...lines];
    for (const item of items) {
      const index = unused.findIndex(
        (line) =>
          line.terms.templateId === item.catalogItemId &&
          line.terms.price.equals(item.lineTotal) &&
          line.sellerStaffId === item.sellerStaffId,
      );
      if (index < 0)
        throw new Error(`No abonement terms for order item ${item.id}`);
      const [line] = unused.splice(index, 1);
      await this.loyalty.issueAbonement(tx, {
        brandId: location.brandId,
        clientId: order.clientId,
        terms: line.terms,
        currency: order.currency,
        soldLocationId: location.id,
        timezone: location.timezone,
        orderId: order.id,
        orderItemId: item.id,
        sellerStaffId: item.sellerStaffId,
        issuedAt: order.occurredAt,
        actor,
      });
      if (item.sellerStaffId)
        await this.earnings.recordForLoyaltySale(
          {
            locationId: location.id,
            orderId: order.id,
            orderItemId: item.id,
            sellerStaffId: item.sellerStaffId,
            price: item.lineTotal,
            currency: order.currency,
            occurredAt: order.occurredAt,
            description: item.title,
          },
          tx,
        );
    }
  }
}
