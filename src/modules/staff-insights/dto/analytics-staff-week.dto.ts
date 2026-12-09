import { ApiProperty } from '@nestjs/swagger';

export class AnalyticsStaffWeekDto {
  @ApiProperty({ type: String, description: 'Monday, YYYY-MM-DD' })
  from: string;

  @ApiProperty({ type: String, description: 'Sunday, YYYY-MM-DD' })
  to: string;
}
