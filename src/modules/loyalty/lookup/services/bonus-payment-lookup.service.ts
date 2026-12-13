import { BadRequestException, Injectable } from '@nestjs/common';
import { LocationService } from '../../../location/services/location.service.js';
import { OrderPaymentsFacade } from '../../../orders/order-payments.facade.js';
import { BonusPaymentInfo } from '../../interfaces/bonus-payment-info.interface.js';
import { LoyaltyFacade } from '../../loyalty.facade.js';
import { BonusPaymentRequestDto } from '../dto/bonus-payment-request.dto.js';

/**
 * The bonus line of the payment window (docs/loyalty-stage2-api.md, section 6): the client of the
 * visit or sale, its eligible lines by the same rules as the payment, the program and the balance.
 * Lives with the certificate lookup: it reads orders, which depend on loyalty.
 */
@Injectable()
export class BonusPaymentLookupService {
  constructor(
    private readonly loyalty: LoyaltyFacade,
    private readonly orderPayments: OrderPaymentsFacade,
    private readonly locations: LocationService,
  ) {}

  /** 400 without bookingId and orderId; 404 for an unknown order or booking of the location. */
  async info(locationId: string, query: BonusPaymentRequestDto): Promise<BonusPaymentInfo> {
    if (!query.bookingId && !query.orderId)
      throw new BadRequestException('bookingId or orderId is required');
    const { brandId } = await this.locations.findById(locationId);
    const target = await this.orderPayments.certificateTarget(locationId, {
      orderId: query.orderId,
      bookingId: query.bookingId,
    });
    return this.loyalty.bonusPaymentInfo(brandId, target.clientId, target.base);
  }
}
