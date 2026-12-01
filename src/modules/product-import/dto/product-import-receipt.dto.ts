import { ApiProperty } from '@nestjs/swagger';

export class ProductImportReceiptDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: Number })
  products: number;

  @ApiProperty({ type: String, example: '4560.00' })
  totalCost: string;
}
