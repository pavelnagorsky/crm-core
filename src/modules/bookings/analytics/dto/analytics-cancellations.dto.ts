import { ApiProperty } from '@nestjs/swagger';

export class AnalyticsCancellationsDto {
  @ApiProperty({ type: Number, description: 'Cancelled by the client' })
  byClient: number;

  @ApiProperty({ type: Number, description: 'Cancelled by the salon' })
  bySalon: number;

  @ApiProperty({ type: Number, description: 'Cancelled less than 24 hours before the visit' })
  lateCount: number;

  @ApiProperty({ type: Number })
  noShow: number;
}
