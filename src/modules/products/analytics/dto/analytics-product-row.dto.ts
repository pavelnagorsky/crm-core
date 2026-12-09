import { ApiProperty } from '@nestjs/swagger';

export class AnalyticsProductRowDto {
  @ApiProperty({ type: String, format: 'uuid' })
  productId: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: Number, description: 'Sold, net of returns' })
  qty: number;

  @ApiProperty({ type: Number })
  revenue: number;

  @ApiProperty({ type: Number, nullable: true, description: 'Revenue minus cost; null while a sold line has no cost price' })
  profit: number | null;

  @ApiProperty({ type: Number, nullable: true, description: 'On hand now; null when the product is not tracked' })
  stock: number | null;

  @ApiProperty({ type: Boolean, description: 'The stock has reached the reorder level' })
  lowStock: boolean;
}
