import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { LoyaltyAbonementsStatsDto } from '../dto/loyalty-abonements-stats.dto.js';
import { LoyaltyCertificatesStatsDto } from '../dto/loyalty-certificates-stats.dto.js';
import { LoyaltyTilesDto } from '../dto/loyalty-tiles.dto.js';
import { LoyaltyWeekDto } from '../dto/loyalty-week.dto.js';
import { MetricUnit } from '../enums/metric-unit.enum.js';
import { SeriesGranularity } from '../enums/series-granularity.enum.js';
import { AnalyticsKpiDto } from '../dto/analytics-kpi.dto.js';
import { LoyaltyReportData } from '../interfaces/loyalty-report-data.interface.js';
import { sumByBucket } from '../rules/analytics-kpi.js';
import { AnalyticsKpiFactory } from './analytics-kpi.factory.js';
import { DashboardBucketFactory } from './dashboard-bucket.factory.js';

const num = (value: Prisma.Decimal) => value.toNumber();

/** The tiles, the weekly chart and the two kind cards of the loyalty tab. */
@Injectable()
export class LoyaltyReportFactory {
  constructor(
    private readonly buckets: DashboardBucketFactory,
    private readonly kpis: AnalyticsKpiFactory,
  ) {}

  tiles(data: LoyaltyReportData): LoyaltyTilesDto {
    const { movement, previousMovement: before, redeemedHere, stats } = data;
    const kpi = (
      value: Prisma.Decimal,
      previous: Prisma.Decimal | undefined,
      higherIsBetter: boolean,
    ): AnalyticsKpiDto =>
      this.kpis.fromPoints({
        unit: MetricUnit.CURRENCY,
        value: num(value),
        previous: previous === undefined ? undefined : num(previous),
        higherIsBetter,
        points: [],
        previousPoints: [],
      });
    return {
      sold: kpi(movement.sold, before?.sold, true),
      refunded: MoneyUtils.format(movement.refundedMoney),
      soldCount: {
        certificates: stats.certificates.soldCount,
        abonements: stats.abonements.soldCount,
      },
      redeemed: kpi(
        redeemedHere.certificate.amount.plus(redeemedHere.abonement.value),
        data.previousRedeemedMoney ?? undefined,
        true,
      ),
      redeemedCounts: {
        payments: redeemedHere.certificate.paymentsCount,
        visits: redeemedHere.abonement.visits,
      },
      expired: kpi(movement.expired, before?.expired, false),
      closing: kpi(movement.closing, before?.closing, true),
    };
  }

  weekly(data: LoyaltyReportData): LoyaltyWeekDto[] {
    const { range, weeks, previousWeeks } = data;
    const starts = this.buckets.bucketStartsForBounds(
      range.from,
      range.to,
      SeriesGranularity.WEEK,
      range.timezone,
    );
    const sold = sumByBucket(starts, weeks, (row) => num(row.sold));
    const redeemed = sumByBucket(starts, weeks, (row) => num(row.redeemed));
    const previousStarts = this.buckets.bucketStartsForBounds(
      range.previousFrom,
      range.previousTo,
      SeriesGranularity.WEEK,
      range.timezone,
    );
    const previousSold = previousWeeks
      ? sumByBucket(previousStarts, previousWeeks, (row) => num(row.sold))
      : null;
    const previousRedeemed = previousWeeks
      ? sumByBucket(previousStarts, previousWeeks, (row) => num(row.redeemed))
      : null;
    return starts.map((from, index) => ({
      from: from.toISOString(),
      to: (starts[index + 1] ?? range.to).toISOString(),
      sold: sold[index],
      redeemed: redeemed[index],
      previousSold: previousSold ? (previousSold[index] ?? 0) : null,
      previousRedeemed: previousRedeemed ? (previousRedeemed[index] ?? 0) : null,
    }));
  }

  certificates(data: LoyaltyReportData): LoyaltyCertificatesStatsDto {
    const { certificates } = data.stats;
    const popular = certificates.popularNominal;
    return {
      soldCount: certificates.soldCount,
      soldAmount: num(certificates.soldAmount),
      redeemedHere: num(data.redeemedHere.certificate.amount),
      avgNominal:
        certificates.soldCount > 0
          ? +num(certificates.soldAmount.div(certificates.soldCount)).toFixed(2)
          : null,
      popularNominal: popular
        ? {
            amount: num(popular.amount),
            count: popular.count,
            of: certificates.soldCount,
          }
        : null,
    };
  }

  abonements(data: LoyaltyReportData): LoyaltyAbonementsStatsDto {
    const { abonements } = data.stats;
    const popular = abonements.popularTemplate;
    return {
      soldCount: abonements.soldCount,
      soldAmount: num(abonements.soldAmount),
      visitsHere: data.redeemedHere.abonement.visits,
      visitsValue: num(data.redeemedHere.abonement.value),
      popularTemplate: popular
        ? { name: popular.name, count: popular.count, of: abonements.soldCount }
        : null,
      visitsLeft: num(abonements.visitsLeft),
      clientsWithVisitsLeft: abonements.clientsWithVisitsLeft,
    };
  }
}
