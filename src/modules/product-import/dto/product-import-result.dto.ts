import { ApiProperty } from '@nestjs/swagger';
import { ProductImportResult } from '../interfaces/product-import-result.interface.js';
import { ProductImportReceiptDto } from './product-import-receipt.dto.js';

export class ProductImportResultDto {
  @ApiProperty({ type: Number })
  created: number;

  @ApiProperty({ type: Number })
  connected: number;

  @ApiProperty({ type: Number })
  similarSkipped: number;

  @ApiProperty({ type: Number })
  skipped: number;

  @ApiProperty({ type: Number })
  errors: number;

  @ApiProperty({ type: () => ProductImportReceiptDto, isArray: true })
  receipts: ProductImportReceiptDto[];

  static fromResult(result: ProductImportResult): ProductImportResultDto {
    return Object.assign(new ProductImportResultDto(), result);
  }
}
