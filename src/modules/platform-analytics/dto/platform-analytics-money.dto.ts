import { ApiProperty } from '@nestjs/swagger';
import { Money } from '../../billing/interfaces/money.interface.js';
import { AnalyticsMetric as Metric } from '../enums/analytics-metric.enum.js';
import { MoneySnapshot } from '../interfaces/money-snapshot.interface.js';
import { monthsOf } from '../rules/analytics-range.js';
import { listKey } from '../rules/business-lists.js';
import { PlatformAnalyticsAmountDto } from './platform-analytics-amount.dto.js';
import { PlatformAnalyticsChangeDto } from './platform-analytics-change.dto.js';
import { PlatformAnalyticsLostDto } from './platform-analytics-lost.dto.js';
import { PlatformAnalyticsMoneyTotalDto } from './platform-analytics-money-total.dto.js';
import { PlatformAnalyticsMonthDto } from './platform-analytics-month.dto.js';
import { PlatformAnalyticsPeriodDto } from './platform-analytics-period.dto.js';
import { PlatformAnalyticsPlanDto } from './platform-analytics-plan.dto.js';
import { PlatformAnalyticsReceivedDto } from './platform-analytics-received.dto.js';

/** Currencies never add up: every sum has an entry for each. */
export class PlatformAnalyticsMoneyDto {
  @ApiProperty({ type: () => PlatformAnalyticsPeriodDto })
  period: PlatformAnalyticsPeriodDto;

  @ApiProperty({ type: () => PlatformAnalyticsReceivedDto, isArray: true })
  received: PlatformAnalyticsReceivedDto[];

  @ApiProperty({
    type: () => PlatformAnalyticsReceivedDto,
    isArray: true,
    nullable: true,
    description: 'In the previous period; null: nothing to compare with',
  })
  previousReceived: PlatformAnalyticsReceivedDto[] | null;

  @ApiProperty({
    type: () => PlatformAnalyticsMoneyTotalDto,
    description: 'Regularly, today: a year is a twelfth',
  })
  monthlyIncome: PlatformAnalyticsMoneyTotalDto;

  @ApiProperty({
    type: () => PlatformAnalyticsMoneyTotalDto,
    description: 'In the next 30 days, from businesses that pay',
  })
  expected: PlatformAnalyticsMoneyTotalDto;

  @ApiProperty({
    type: () => PlatformAnalyticsChangeDto,
    description: 'Now and right before the period',
  })
  paying: PlatformAnalyticsChangeDto;

  @ApiProperty({ description: 'Living businesses' })
  businesses: number;

  @ApiProperty({
    type: () => PlatformAnalyticsMonthDto,
    isArray: true,
    description: 'Every calendar month of the period, the earliest first',
  })
  months: PlatformAnalyticsMonthDto[];

  @ApiProperty({
    type: () => PlatformAnalyticsPlanDto,
    isArray: true,
    description: 'The AI is bought with a plan: it adds no businesses',
  })
  plans: PlatformAnalyticsPlanDto[];

  @ApiProperty({
    description: '«Не продлили» and «Не купили» in the period, all of them',
  })
  lostCount: number;

  @ApiProperty({
    type: () => PlatformAnalyticsLostDto,
    isArray: true,
    description: 'The latest 10',
  })
  lost: PlatformAnalyticsLostDto[];

  static of({
    snapshot,
    lost,
  }: {
    snapshot: MoneySnapshot;
    lost: Parameters<typeof PlatformAnalyticsLostDto.fromFact>[0][];
  }): PlatformAnalyticsMoneyDto {
    const { range, lists, received, previousReceived } = snapshot;
    const total = (sums: Money[], metric: Metric) => ({
      amounts: sums.map((sum) => PlatformAnalyticsAmountDto.fromMoney(sum)),
      businesses: lists[listKey(metric)].length,
    });
    return Object.assign(new PlatformAnalyticsMoneyDto(), {
      period: PlatformAnalyticsPeriodDto.fromRange(range),
      received: PlatformAnalyticsReceivedDto.byCurrency(received),
      previousReceived:
        previousReceived &&
        PlatformAnalyticsReceivedDto.byCurrency(previousReceived),
      monthlyIncome: total(snapshot.monthlyIncome, Metric.MONTHLY_INCOME),
      expected: total(snapshot.expected, Metric.EXPECTED),
      paying: snapshot.paying,
      businesses: snapshot.businesses,
      months: monthsOf(range).map((month) => ({
        month,
        received: PlatformAnalyticsReceivedDto.byCurrency(
          received.filter((item) => item.month === month),
        ),
      })),
      plans: snapshot.plans.map((plan) =>
        PlatformAnalyticsPlanDto.fromPlan(plan),
      ),
      lostCount: snapshot.lost.length,
      lost: lost.map((fact) => PlatformAnalyticsLostDto.fromFact(fact)),
    });
  }
}
