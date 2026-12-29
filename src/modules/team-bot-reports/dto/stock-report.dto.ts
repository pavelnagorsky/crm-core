import { ApiProperty } from '@nestjs/swagger';
import { ProductUnit } from '@prisma/client';
import { StockReport } from '../interfaces/stock-report.interface.js';
import { LowProductDto } from './low-product.dto.js';

export class StockReportDto {
  @ApiProperty({
    type: () => LowProductDto,
    isArray: true,
    description: 'Up to 15, what ends first goes first',
  })
  products: LowProductDto[];

  @ApiProperty()
  total: number;

  @ApiProperty({ description: 'The list in the cabinet' })
  url: string;

  static from(
    { products, total, url }: StockReport,
    units: Record<ProductUnit, { short: string }>,
  ): StockReportDto {
    return {
      products: products.map((product) => LowProductDto.from(product, units)),
      total,
      url,
    };
  }
}
