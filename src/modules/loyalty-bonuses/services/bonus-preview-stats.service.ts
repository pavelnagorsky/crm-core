import { Injectable } from '@nestjs/common';
import { ClientReportAggregatesService } from '../../bookings/aggregates/services/client-report-aggregates.service.js';
import { BonusPreviewStats } from '../interfaces/bonus-preview-stats.interface.js';
import { previewPeriods, previewStats } from '../rules/bonus-preview.rules.js';
import { BonusProgramService } from './bonus-program.service.js';
import { LoyaltyPurchasesService } from './loyalty-purchases.service.js';

/**
 * Raw numbers of the setup hints (docs/loyalty-stage2-api.md, section 2a): active purchases of
 * the active locations, months of the brand zone, the current month left out. Works with the
 * program off and before its first save.
 */
@Injectable()
export class BonusPreviewStatsService {
  constructor(
    private readonly programService: BonusProgramService,
    private readonly purchases: LoyaltyPurchasesService,
    private readonly clientReports: ClientReportAggregatesService,
  ) {}

  async get(brandId: string, now = new Date()): Promise<BonusPreviewStats> {
    const locale = await this.programService.locale(brandId);
    const periods = previewPeriods(now, locale.timezone);
    const [rows, newClientsCount] = await Promise.all([
      this.purchases.previewRows(locale.locationIds, periods.checkFrom, periods.to),
      this.clientReports.firstVisitClientsCount({
        brandId,
        brandLocationIds: locale.locationIds,
        locationIds: locale.locationIds,
        from: periods.lastMonthFrom,
        to: periods.to,
        timezone: locale.timezone,
      }),
    ]);
    return previewStats(rows, periods, newClientsCount, locale.currency);
  }
}
