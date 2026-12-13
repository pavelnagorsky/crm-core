import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { CertificateMovement } from '../../loyalty/interfaces/certificate-movement.interface.js';
import { totalMovement } from '../../loyalty/rules/certificate-movement.rules.js';
import { DashboardRangeDto } from '../dto/dashboard-range.dto.js';
import { LocationBonusAnalytics } from '../interfaces/location-bonus-analytics.interface.js';
import { LoyaltyAnalytics } from '../interfaces/loyalty-analytics.interface.js';
import { LoyaltyReportFactory } from '../factories/loyalty-report.factory.js';
import { DashboardRangeService } from './dashboard-range.service.js';

/** The «Лояльность» block of the location analytics (docs/loyalty-stage3-api.md, section 10). */
@Injectable()
export class LocationLoyaltyAnalyticsService {
  constructor(
    private readonly ranges: DashboardRangeService,
    private readonly loyalty: LoyaltyFacade,
    private readonly reports: LoyaltyReportFactory,
  ) {}

  /** The «Бонусы» block (docs/loyalty-stage2-api.md, section 13): the period and its movement. */
  async bonuses(locationId: string, dto: DashboardRangeDto): Promise<LocationBonusAnalytics> {
    const range = await this.ranges.resolve(locationId, dto);
    const movement = await this.loyalty.bonusMovementHere({
      locationId,
      from: range.from,
      to: range.to,
    });
    return { range, movement };
  }

  async read(
    locationId: string,
    dto: DashboardRangeDto,
  ): Promise<LoyaltyAnalytics> {
    const range = await this.ranges.resolve(locationId, dto);
    const window = { locationId, from: range.from, to: range.to };
    const previousWindow = range.compareWithPrevious
      ? { locationId, from: range.previousFrom, to: range.previousTo }
      : null;
    const [
      certificates,
      abonements,
      certificateRedeemed,
      abonementRedeemed,
      stats,
      weeks,
      previousMovement,
      previousRedeemedMoney,
      previousWeeks,
    ] = await Promise.all([
      this.loyalty.certificateMovement(window),
      this.loyalty.abonementMovement(window),
      this.loyalty.certificateRedeemedHere(window),
      this.loyalty.abonementRedeemedHere(window),
      this.loyalty.salesStats(window),
      this.loyalty.weeklyMovement(window, range.timezone),
      previousWindow ? this.movement(previousWindow) : null,
      previousWindow ? this.redeemedMoney(previousWindow) : null,
      previousWindow
        ? this.loyalty.weeklyMovement(previousWindow, range.timezone)
        : null,
    ]);
    const movement = totalMovement(certificates, abonements);
    const redeemedHere = {
      certificate: certificateRedeemed,
      abonement: abonementRedeemed,
    };
    const report = {
      range,
      movement,
      previousMovement,
      previousRedeemedMoney,
      redeemedHere,
      stats,
      weeks,
      previousWeeks,
    };
    return {
      range,
      movement: { certificates, abonements, total: movement },
      redeemedHere,
      tiles: this.reports.tiles(report),
      weekly: this.reports.weekly(report),
      certificates: this.reports.certificates(report),
      abonements: this.reports.abonements(report),
    };
  }

  private async redeemedMoney(window: {
    locationId: string;
    from: Date;
    to: Date;
  }): Promise<Prisma.Decimal> {
    const [certificate, abonement] = await Promise.all([
      this.loyalty.certificateRedeemedHere(window),
      this.loyalty.abonementRedeemedHere(window),
    ]);
    return certificate.amount.plus(abonement.value);
  }

  private async movement(window: {
    locationId: string;
    from: Date;
    to: Date;
  }): Promise<CertificateMovement> {
    const [certificates, abonements] = await Promise.all([
      this.loyalty.certificateMovement(window),
      this.loyalty.abonementMovement(window),
    ]);
    return totalMovement(certificates, abonements);
  }
}
