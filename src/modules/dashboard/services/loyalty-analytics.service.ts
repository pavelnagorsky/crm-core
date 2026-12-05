import { Injectable } from '@nestjs/common';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { totalMovement } from '../../loyalty/rules/certificate-movement.rules.js';
import { PaymentsAggregatesService } from '../../payments/aggregates/services/payments-aggregates.service.js';
import { DashboardRangeDto } from '../dto/dashboard-range.dto.js';
import { LoyaltyAnalytics } from '../interfaces/loyalty-analytics.interface.js';
import { DashboardRangeService } from './dashboard-range.service.js';

/** The «Лояльность» block of the location analytics (docs/loyalty-stage3-api.md, section 10). */
@Injectable()
export class LocationLoyaltyAnalyticsService {
  constructor(
    private readonly ranges: DashboardRangeService,
    private readonly loyalty: LoyaltyFacade,
    private readonly payments: PaymentsAggregatesService,
  ) {}

  async read(
    locationId: string,
    dto: DashboardRangeDto,
  ): Promise<LoyaltyAnalytics> {
    const range = await this.ranges.resolve(locationId, dto);
    const window = { locationId, from: range.from, to: range.to };
    const [
      certificates,
      abonements,
      certificateRedeemed,
      abonementRedeemed,
      money,
    ] = await Promise.all([
      this.loyalty.certificateMovement(window),
      this.loyalty.abonementMovement(window),
      this.loyalty.certificateRedeemedHere(window),
      this.loyalty.abonementRedeemedHere(window),
      this.payments.moneyTotals(window),
    ]);
    return {
      range,
      movement: {
        certificates,
        abonements,
        total: totalMovement(certificates, abonements),
      },
      redeemedHere: {
        certificate: certificateRedeemed,
        abonement: abonementRedeemed,
      },
      money,
    };
  }
}
