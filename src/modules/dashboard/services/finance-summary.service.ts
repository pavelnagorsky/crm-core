import { Injectable } from '@nestjs/common';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { LocationService } from '../../location/services/location.service.js';
import { PaymentsAggregatesService } from '../../payments/aggregates/services/payments-aggregates.service.js';
import { FinanceSummaryRequestDto } from '../dto/finance-summary-request.dto.js';
import { FinanceSummary } from '../interfaces/finance-summary.interface.js';
import { assertFinanceSummaryPeriod } from '../rules/finance-summary-period.js';

/**
 * Money of a period for the till and the terminal, counted by the day it changed hands.
 * The whole location is included because the till and terminal are shared.
 */
@Injectable()
export class FinanceSummaryService {
  constructor(
    private readonly locations: LocationService,
    private readonly paymentsAggregates: PaymentsAggregatesService,
  ) {}

  async summary(
    locationId: string,
    dto: FinanceSummaryRequestDto,
  ): Promise<FinanceSummary> {
    assertFinanceSummaryPeriod(dto.from, dto.to);
    const { timezone, currency } = await this.locations.getLocale(locationId);
    const bounds = TimeUtils.zonedDaysRange(dto.from, dto.to, timezone);
    const range = { locationId, from: bounds.gte!, to: bounds.lt! };
    const money = await this.paymentsAggregates.moneyTotals(range);
    return {
      from: dto.from,
      to: dto.to,
      currency,
      timezone,
      money,
    };
  }
}
