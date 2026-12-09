import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsStaffLoadDto } from './analytics-staff-load.dto.js';
import { AnalyticsStaffWeekDto } from './analytics-staff-week.dto.js';

export class AnalyticsWeeklyLoadDto {
  @ApiProperty({ type: () => [AnalyticsStaffWeekDto] })
  weeks: AnalyticsStaffWeekDto[];

  @ApiProperty({ type: () => [AnalyticsStaffLoadDto], description: 'Masters with working time in the period' })
  staff: AnalyticsStaffLoadDto[];

  @ApiProperty({ type: [Number], description: 'Whole salon, percent per week' })
  salonAvg: number[];

  @ApiProperty({ type: Number, nullable: true, description: 'Salon occupancy of the previous period' })
  previousSalonAvgPct: number | null;
}
