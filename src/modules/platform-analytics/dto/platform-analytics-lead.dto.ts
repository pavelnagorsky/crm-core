import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsLeadList } from '../enums/analytics-lead-list.enum.js';

export class PlatformAnalyticsLeadDto {
  @ApiProperty({ enum: AnalyticsLeadList, enumName: 'AnalyticsLeadList' })
  list: AnalyticsLeadList;

  @ApiProperty()
  count: number;
}
