import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsStaffServiceShareDto } from './analytics-staff-service-share.dto.js';

export class AnalyticsStaffRevenueMixDto {
  @ApiProperty({ type: String, format: 'uuid' })
  staffId: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: () => [AnalyticsStaffServiceShareDto], description: 'Up to 3 by revenue' })
  topServices: AnalyticsStaffServiceShareDto[];

  @ApiProperty({ type: Number })
  productsAmount: number;

  @ApiProperty({ type: Number, description: 'Share of new clients among the master\'s clients, percent' })
  newClientsPct: number;
}
