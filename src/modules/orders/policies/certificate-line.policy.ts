import { OrderItemType, Prisma } from '@prisma/client';
import { CertificateSaleTerms } from '../../loyalty/interfaces/certificate-sale-terms.interface.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { OrderCertificateItemDto } from '../dto/order-certificate-item.dto.js';
import { FixedPriceLineIssue } from '../interfaces/fixed-price-line-issue.interface.js';
import { FixedPriceLinePolicy } from '../interfaces/fixed-price-line-policy.interface.js';

/**
 * Gift certificates of a sale (docs/loyalty-stage1-api.md, section 3): the line costs its
 * nominal; each issues an ACTIVE certificate, not linked to the sale client.
 */
export class CertificateLinePolicy
  implements FixedPriceLinePolicy<OrderCertificateItemDto, CertificateSaleTerms>
{
  readonly type = OrderItemType.CERTIFICATE;

  constructor(private readonly loyalty: LoyaltyFacade) {}

  /** 404, 409 CERTIFICATE_TEMPLATE_NOT_ON_SALE, 400 VALIDATION_ERROR `amount`. */
  resolveTerms(
    locationId: string,
    item: OrderCertificateItemDto,
    tx?: Prisma.TransactionClient,
  ): Promise<CertificateSaleTerms> {
    return this.loyalty.resolveTemplateForSale(
      locationId,
      item.templateId,
      item.amount,
      tx,
    );
  }

  templateId(terms: CertificateSaleTerms): string {
    return terms.templateId;
  }

  name(terms: CertificateSaleTerms): string {
    return terms.name;
  }

  price(terms: CertificateSaleTerms): Prisma.Decimal {
    return terms.amount;
  }

  async issue(
    tx: Prisma.TransactionClient,
    line: FixedPriceLineIssue<CertificateSaleTerms>,
  ): Promise<void> {
    await this.loyalty.issueCertificate(tx, {
      brandId: line.location.brandId,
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
