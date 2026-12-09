import { ApiProperty } from '@nestjs/swagger';
import { WidgetPeriodDto } from '../../dashboard/dto/widget-period.dto.js';
import { AnalyticsStaffRevenueMixDto } from './analytics-staff-revenue-mix.dto.js';
import { AnalyticsStaffRowDto } from './analytics-staff-row.dto.js';
import { AnalyticsStaffTilesDto } from './analytics-staff-tiles.dto.js';
import { AnalyticsStaffTotalsDto } from './analytics-staff-totals.dto.js';
import { AnalyticsWeeklyLoadDto } from './analytics-weekly-load.dto.js';

export class AnalyticsStaffDto {
  @ApiProperty({ type: () => WidgetPeriodDto })
  period: WidgetPeriodDto;

  @ApiProperty({ type: () => WidgetPeriodDto })
  previousPeriod: WidgetPeriodDto;

  @ApiProperty({ type: String })
  currency: string;

  @ApiProperty({ type: () => AnalyticsStaffTilesDto })
  tiles: AnalyticsStaffTilesDto;

  @ApiProperty({ type: () => [AnalyticsStaffRowDto], description: 'Revenue first. Masters without data and without working time are left out' })
  rows: AnalyticsStaffRowDto[];

  @ApiProperty({ type: () => AnalyticsStaffTotalsDto })
  totals: AnalyticsStaffTotalsDto;

  @ApiProperty({ type: () => AnalyticsWeeklyLoadDto })
  weeklyLoad: AnalyticsWeeklyLoadDto;

  @ApiProperty({ type: () => [AnalyticsStaffRevenueMixDto], description: 'In the order of the rows' })
  revenueMix: AnalyticsStaffRevenueMixDto[];
}
