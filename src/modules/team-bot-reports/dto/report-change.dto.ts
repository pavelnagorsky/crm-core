import { ApiProperty } from '@nestjs/swagger';

export class ReportChangeDto {
  @ApiProperty({ example: '1 180,00 BYN' })
  revenue: string;

  @ApiProperty()
  visits: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 12,
    description: 'Of the revenue; null when there was none',
  })
  percent: number | null;
}
