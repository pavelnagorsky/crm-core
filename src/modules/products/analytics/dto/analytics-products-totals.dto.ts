import { ApiProperty } from '@nestjs/swagger';

export class AnalyticsProductsTotalsDto {
  @ApiProperty({ type: Number })
  qty: number;

  @ApiProperty({ type: Number })
  revenue: number;

  @ApiProperty({ type: Number, nullable: true, description: 'Of the products with a cost price; null when none has it' })
  profit: number | null;
}
