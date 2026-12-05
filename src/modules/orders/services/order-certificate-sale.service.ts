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
import { OrderCertificateItemDto } from '../dto/order-certificate-item.dto.js';
import { OrderWithItems } from '../interfaces/order-with-items.interface.js';
import { ResolvedCertificateLine } from '../interfaces/resolved-certificate-line.interface.js';

/**
 * Gift certificates sold in a sale (docs/loyalty-stage1-api.md, section 3): a CERTIFICATE line
 * costs its nominal, takes no promotion, discount or custom price and is not priced by the
 * pricing core. The line is confirmed with the sale and issues its certificate in the same
 * transaction.
 */
@Injectable()
export class OrderCertificateSaleService {
  constructor(
    private readonly loyalty: LoyaltyFacade,
    private readonly staff: StaffService,
    private readonly earnings: StaffEarningsService,
  ) {}

  /**
   * The certificates of a request with their templates and sellers. 409
   * CERTIFICATE_TEMPLATE_NOT_ON_SALE, 400 VALIDATION_ERROR `amount`, 400 ORDER_SELLER_INVALID.
   */
  async resolve(
    locationId: string,
    items: readonly OrderCertificateItemDto[],
    tx?: Prisma.TransactionClient,
  ): Promise<ResolvedCertificateLine[]> {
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
    const lines: ResolvedCertificateLine[] = [];
    for (const item of items) {
      const seller = item.sellerStaffId
        ? sellerById.get(item.sellerStaffId)!
        : null;
      lines.push({
        terms: await this.loyalty.resolveTemplateForSale(
          locationId,
          item.templateId,
          item.amount,
          tx,
        ),
        sellerStaffId: seller?.id ?? null,
        sellerName: seller?.name ?? null,
      });
    }
    return lines;
  }

  /** Σ of the nominals. */
  total(lines: readonly ResolvedCertificateLine[]): Prisma.Decimal {
    return lines.reduce(
      (sum, line) => sum.plus(line.terms.amount),
      MoneyUtils.decimal(0),
    );
  }

  /** Confirmed CERTIFICATE lines of a sale at `occurredAt`: every price is the nominal. */
  orderItems(
    lines: readonly ResolvedCertificateLine[],
    occurredAt: Date,
  ): Prisma.OrderItemUncheckedCreateWithoutOrderInput[] {
    return lines.map((line) => ({
      type: OrderItemType.CERTIFICATE,
      status: OrderItemStatus.CONFIRMED,
      catalogItemId: line.terms.templateId,
      title: line.terms.name,
      quantity: 1,
      baseUnitPrice: line.terms.amount,
      listUnitPrice: line.terms.amount,
      customUnitPrice: null,
      unitPrice: line.terms.amount,
      lineSubtotal: line.terms.amount,
      discountTotal: 0,
      lineTotal: line.terms.amount,
      sellerStaffId: line.sellerStaffId,
      sellerName: line.sellerName,
      confirmedAt: occurredAt,
      occurredAt,
    }));
  }

  /**
   * Issues the certificate of each CERTIFICATE line of a sale just created in this
   * transaction from `lines` it was created from, with the seller's commission (docs/loyalty-stage3-api.md, section 4). Lines created together have no order of
   * their own: each takes a resolved line with its template, nominal and seller (equal ones
   * are interchangeable).
   */
  async issue(
    tx: Prisma.TransactionClient,
    order: OrderWithItems,
    location: Pick<Location, 'id' | 'brandId' | 'timezone'>,
    lines: readonly ResolvedCertificateLine[],
    actor: AuditActor,
  ): Promise<void> {
    const items = order.items.filter(
      (item) => item.type === OrderItemType.CERTIFICATE,
    );
    const unused = [...lines];
    for (const item of items) {
      const index = unused.findIndex(
        (line) =>
          line.terms.templateId === item.catalogItemId &&
          line.terms.amount.equals(item.lineTotal) &&
          line.sellerStaffId === item.sellerStaffId,
      );
      if (index < 0)
        throw new Error(`No certificate terms for order item ${item.id}`);
      const [line] = unused.splice(index, 1);
      await this.loyalty.issueCertificate(tx, {
        brandId: location.brandId,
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
