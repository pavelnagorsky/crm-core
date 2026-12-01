import { ApiProperty } from '@nestjs/swagger';
import { ProductImportRowError } from '../enums/product-import-row-error.enum.js';

export class ProductImportErrorDto {
  @ApiProperty({ type: Number, description: 'Row number as in Excel.' })
  row: number;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The header of the column in the file.',
  })
  column: string | null;

  @ApiProperty({ type: String, nullable: true })
  value: string | null;

  @ApiProperty({
    enum: ProductImportRowError,
    enumName: 'ProductImportRowError',
  })
  code: ProductImportRowError;
}
