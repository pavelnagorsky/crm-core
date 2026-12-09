import { ApiProperty } from '@nestjs/swagger';

export class AnalyticsStaffServiceShareDto {
  @ApiProperty({ type: String, format: 'uuid' })
  serviceId: string;

  @ApiProperty({ type: String })
  title: string;

  @ApiProperty({ type: Number, description: 'Share of the master\'s service revenue, percent' })
  sharePct: number;

  @ApiProperty({ type: Number })
  amount: number;
}
