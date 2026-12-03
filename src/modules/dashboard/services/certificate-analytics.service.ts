import { Injectable } from '@nestjs/common';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { PaymentsAggregatesService } from '../../payments/aggregates/services/payments-aggregates.service.js';
import { DashboardRangeDto } from '../dto/dashboard-range.dto.js';
import { CertificateAnalytics } from '../interfaces/certificate-analytics.interface.js';
import { DashboardRangeService } from './dashboard-range.service.js';

/** The «Сертификаты» block of the location analytics (docs/loyalty-stage1-api.md, section 10). */
@Injectable()
export class CertificateAnalyticsService {
  constructor(
    private readonly ranges: DashboardRangeService,
    private readonly loyalty: LoyaltyFacade,
    private readonly payments: PaymentsAggregatesService,
  ) {}

  async read(
    locationId: string,
    dto: DashboardRangeDto,
  ): Promise<CertificateAnalytics> {
    const range = await this.ranges.resolve(locationId, dto);
    const window = { locationId, from: range.from, to: range.to };
    const [movement, redeemedHere, money] = await Promise.all([
      this.loyalty.certificateMovement(window),
      this.loyalty.certificateRedeemedHere(window),
      this.payments.moneyTotals(window),
    ]);
    return { range, movement, redeemedHere, money };
  }
}
