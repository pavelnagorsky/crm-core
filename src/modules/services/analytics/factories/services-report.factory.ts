import { Injectable } from '@nestjs/common';
import { MetricUnit } from '../../../dashboard/enums/metric-unit.enum.js';
import { AnalyticsKpiFactory } from '../../../dashboard/factories/analytics-kpi.factory.js';
import { DashboardBucketFactory } from '../../../dashboard/factories/dashboard-bucket.factory.js';
import { sharePct } from '../../../dashboard/rules/analytics-kpi.js';
import { AnalyticsServicesTilesDto } from '../dto/analytics-services-tiles.dto.js';
import { AnalyticsServicesDto } from '../dto/analytics-services.dto.js';
import {
  ServicesPeriodData,
  ServicesReportData,
} from '../interfaces/services-report-data.interface.js';
import { serviceCategoryRows, serviceReportRows } from '../rules/service-report.js';

const sum = (values: Iterable<number>) => [...values].reduce((a, b) => a + b, 0);

interface PeriodTotals {
  servicesRevenue: number;
  servicesCount: number;
  productsQty: number;
  productsRevenue: number;
}

function totals(period: ServicesPeriodData): PeriodTotals {
  return {
    servicesRevenue: sum(period.services.map((row) => row.revenue.toNumber())),
    servicesCount: sum(period.services.map((row) => row.count)),
    productsQty: sum(period.products.map((row) => row.quantity.toNumber())),
    productsRevenue: sum(period.products.map((row) => row.revenue.toNumber())),
  };
}

@Injectable()
export class ServicesReportFactory {
  constructor(
    private readonly buckets: DashboardBucketFactory,
    private readonly kpis: AnalyticsKpiFactory,
  ) {}

  build(data: ServicesReportData): AnalyticsServicesDto {
    const { range, current, previous } = data;
    const days = Math.max(
      Math.round((range.to.getTime() - range.from.getTime()) / 86_400_000),
      1,
    );
    return {
      period: this.buckets.periodDto(range),
      previousPeriod: this.buckets.previousPeriodDto(range),
      currency: range.currency,
      tiles: this.tiles(totals(current), previous && totals(previous)),
      categories: serviceCategoryRows(current.services, previous?.services),
      services: serviceReportRows(current.services, previous?.services),
      idle: {
        days,
        services: data.idle.map((item) => ({ serviceId: item.serviceId, title: item.title })),
      },
    };
  }

  private tiles(now: PeriodTotals, before: PeriodTotals | undefined): AnalyticsServicesTilesDto {
    const tile = (
      unit: MetricUnit,
      pick: (value: PeriodTotals) => number,
    ) =>
      this.kpis.fromPoints({
        unit,
        value: pick(now),
        previous: before && pick(before),
        higherIsBetter: true,
        points: [],
        previousPoints: [],
      });
    const avgPrice = (value: PeriodTotals) =>
      value.servicesCount > 0 ? value.servicesRevenue / value.servicesCount : 0;
    const productsShare = (value: PeriodTotals) =>
      sharePct(value.productsRevenue, value.productsRevenue + value.servicesRevenue);
    return {
      servicesRevenue: tile(MetricUnit.CURRENCY, (value) => value.servicesRevenue),
      servicesCount: tile(MetricUnit.COUNT, (value) => value.servicesCount),
      avgPrice: tile(MetricUnit.CURRENCY, avgPrice),
      productsQty: tile(MetricUnit.COUNT, (value) => value.productsQty),
      productsRevenue: tile(MetricUnit.CURRENCY, (value) => value.productsRevenue),
      productsSharePct: tile(MetricUnit.PERCENT, productsShare),
    };
  }
}
