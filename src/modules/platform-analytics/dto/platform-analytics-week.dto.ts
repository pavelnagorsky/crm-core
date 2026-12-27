import { ApiProperty } from '@nestjs/swagger';

export class PlatformAnalyticsWeekDto {
  @ApiProperty({
    type: String,
    format: 'date',
    description: 'The Monday; the last week still goes on',
  })
  weekStart: string;

  @ApiProperty({ description: 'At the end of the week, today for the last' })
  working: number;

  @ApiProperty({ description: '«Начали работать»' })
  started: number;

  @ApiProperty({ description: '«Затихли», the deleted ones included' })
  stopped: number;
}
