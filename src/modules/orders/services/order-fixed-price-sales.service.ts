import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AbonementSaleTerms } from '../../loyalty/interfaces/abonement-sale-terms.interface.js';
import { CertificateSaleTerms } from '../../loyalty/interfaces/certificate-sale-terms.interface.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { OrderAbonementItemDto } from '../dto/order-abonement-item.dto.js';
import { OrderCertificateItemDto } from '../dto/order-certificate-item.dto.js';
import { AbonementLinePolicy } from '../policies/abonement-line.policy.js';
import { CertificateLinePolicy } from '../policies/certificate-line.policy.js';
import { FixedPriceLineSale } from './fixed-price-line-sale.js';

/** The fixed-price lines a sale sells: certificates and abonements. */
@Injectable()
export class OrderFixedPriceSales {
  readonly certificates: FixedPriceLineSale<
    OrderCertificateItemDto,
    CertificateSaleTerms
  >;
  readonly abonements: FixedPriceLineSale<
    OrderAbonementItemDto,
    AbonementSaleTerms
  >;

  constructor(staff: StaffService, loyalty: LoyaltyFacade) {
    this.certificates = new FixedPriceLineSale(
      staff,
      new CertificateLinePolicy(loyalty),
    );
    this.abonements = new FixedPriceLineSale(
      staff,
      new AbonementLinePolicy(loyalty),
    );
  }

  /** An abonement is personal: its sale needs the client (400 ABONEMENT_REQUIRES_CLIENT). */
  assertAbonementClient(
    items: readonly OrderAbonementItemDto[] | undefined,
    clientId: string | null | undefined,
  ): void {
    if (items?.length && !clientId)
      throw new AppException(
        ErrorCode.ABONEMENT_REQUIRES_CLIENT,
        HttpStatus.BAD_REQUEST,
      );
  }
}
