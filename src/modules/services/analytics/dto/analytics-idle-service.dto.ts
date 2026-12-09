import { ApiProperty } from '@nestjs/swagger';

export class AnalyticsIdleServiceDto {
  @ApiProperty({ type: String, format: 'uuid' })
  serviceId: string;

  @ApiProperty({ type: String })
  title: string;
}
