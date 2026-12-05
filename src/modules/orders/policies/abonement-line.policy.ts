import { HttpStatus } from '@nestjs/common';
import { OrderItemType, Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AbonementSaleTerms } from '../../loyalty/interfaces/abonement-sale-terms.interface.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { OrderAbonementItemDto } from '../dto/order-abonement-item.dto.js';
import { FixedPriceLineIssue } from '../interfaces/fixed-price-line-issue.interface.js';
import { FixedPriceLinePolicy } from '../interfaces/fixed-price-line-policy.interface.js';
import { OrderWithItems } from '../interfaces/order-with-items.interface.js';

/**
 * Abonements of a sale (docs/loyalty-stage3-api.md, section 3): the line costs the template
 * price; each issues an ACTIVE abonement of the sale client. The revenue does not wait for a
 * payment mark.
 */
export class AbonementLinePolicy
  implements FixedPriceLinePolicy<OrderAbonementItemDto, AbonementSaleTerms>
{
  readonly type = OrderItemType.ABONEMENT;

  constructor(private readonly loyalty: LoyaltyFacade) {}

  /** 404 for another brand, 409 ABONEMENT_TEMPLATE_NOT_ON_SALE. */
  resolveTerms(
    locationId: string,
    item: OrderAbonementItemDto,
    tx?: Prisma.TransactionClient,
  ): Promise<AbonementSaleTerms> {
    return this.loyalty.resolveAbonementTemplateForSale(
      locationId,
      item.templateId,
      tx,
    );
  }

  templateId(terms: AbonementSaleTerms): string {
    return terms.templateId;
  }

  name(terms: AbonementSaleTerms): string {
    return terms.name;
  }

  price(terms: AbonementSaleTerms): Prisma.Decimal {
    return terms.price;
  }

  /** Checked before the sale is created; a sale that lost its client is a bug, not input. */
  assertIssuable(order: OrderWithItems): void {
    if (!order.clientId)
      throw new AppException(
        ErrorCode.ABONEMENT_REQUIRES_CLIENT,
        HttpStatus.BAD_REQUEST,
      );
  }

  async issue(
    tx: Prisma.TransactionClient,
    line: FixedPriceLineIssue<AbonementSaleTerms>,
  ): Promise<void> {
    await this.loyalty.issueAbonement(tx, {
      brandId: line.location.brandId,
      clientId: line.order.clientId!,
      terms: line.terms,
      currency: line.order.currency,
      soldLocationId: line.location.id,
      timezone: line.location.timezone,
      orderId: line.order.id,
      orderItemId: line.orderItemId,
      sellerStaffId: line.sellerStaffId,
      issuedAt: line.order.occurredAt,
      actor: line.actor,
    });
  }
}
