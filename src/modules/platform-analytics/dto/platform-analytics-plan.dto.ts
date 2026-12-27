import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsPlan } from '../interfaces/analytics-plan.interface.js';
import { shareOf } from '../rules/slices.js';
import { PlatformAnalyticsAmountDto } from './platform-analytics-amount.dto.js';

export class PlatformAnalyticsPlanDto {
  @ApiProperty({ description: 'The id of the plan, or AI: the AI for clients' })
  key: string;

  @ApiProperty({ type: String, nullable: true, description: 'Null for the AI' })
  name: string | null;

  @ApiProperty({ description: 'Businesses that pay for it' })
  paying: number;

  @ApiProperty({ description: 'Of them: for a year' })
  yearly: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Whole percent of `yearly`; null: fewer than 20 pay',
  })
  yearlyShare: number | null;

  @ApiProperty({
    type: () => PlatformAnalyticsAmountDto,
    isArray: true,
    description: 'A month, an entry for each currency',
  })
  monthlyIncome: PlatformAnalyticsAmountDto[];

  static fromPlan(plan: AnalyticsPlan): PlatformAnalyticsPlanDto {
    return Object.assign(new PlatformAnalyticsPlanDto(), {
      ...plan,
      yearlyShare: shareOf(plan.yearly, plan.paying),
      monthlyIncome: plan.monthlyIncome.map((sum) =>
        PlatformAnalyticsAmountDto.fromMoney(sum),
      ),
    });
  }
}
