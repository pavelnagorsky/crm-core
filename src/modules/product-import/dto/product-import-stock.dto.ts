import { ApiProperty } from '@nestjs/swagger';

export class ProductImportStockDto {
  @ApiProperty({ type: Number })
  products: number;

  @ApiProperty({ type: String, example: '4560.00' })
  totalCost: string;
}
