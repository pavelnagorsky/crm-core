import { ApiProperty } from '@nestjs/swagger';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { toMetrics } from '../../occupancy/calculators/load-accumulators.js';
import { LocationTotals } from '../interfaces/location-totals.interface.js';
import { ReportChangeDto } from './report-change.dto.js';

export class ReportTotalsDto {
  @ApiProperty({ example: '1 240,00 BYN' })
  revenue: string;

  @ApiProperty()
  visits: number;

  @ApiProperty()
  newClients: number;

  @ApiProperty()
  cancelled: number;

  @ApiProperty()
  noShow: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Percent of the working time; null: nobody works',
  })
  load: number | null;

  @ApiProperty({
    type: () => ReportChangeDto,
    nullable: true,
    description:
      'The same stretch of the period before, up to the same time of the day; null: no data then',
  })
  before: ReportChangeDto | null;

  static of(totals: LocationTotals): ReportTotalsDto {
    const { currency, revenue, before } = totals;
    const load = toMetrics(totals.load);
    const money = (amount: LocationTotals['revenue']) =>
      MoneyUtils.formatCurrency(MoneyUtils.format(amount), currency);
    return {
      revenue: money(revenue),
      visits: totals.visits,
      newClients: totals.newClients,
      cancelled: totals.cancelled,
      noShow: totals.noShow,
      load: load.closed ? null : Math.round(load.pct),
      before: before && {
        revenue: money(before.revenue),
        visits: before.visits,
        percent: before.revenue.gt(0)
          ? revenue
              .minus(before.revenue)
              .div(before.revenue)
              .times(100)
              .round()
              .toNumber()
          : null,
      },
    };
  }
}
