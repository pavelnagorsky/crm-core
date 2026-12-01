import { ApiProperty } from '@nestjs/swagger';
import { ProductUnit } from '@prisma/client';
import { ProductImportRowAction } from '../enums/product-import-row-action.enum.js';

export class ProductImportRowDto {
  @ApiProperty({ type: Number, description: 'Row number as in Excel.' })
  row: number;

  @ApiProperty({
    enum: ProductImportRowAction,
    enumName: 'ProductImportRowAction',
  })
  action: ProductImportRowAction;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: String, nullable: true })
  categoryName: string | null;

  @ApiProperty({ type: Boolean })
  categoryIsNew: boolean;

  @ApiProperty({ type: String, nullable: true })
  sku: string | null;

  @ApiProperty({ enum: ProductUnit, enumName: 'ProductUnit' })
  unit: ProductUnit;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Null: the product is not sold.',
  })
  retailPrice: string | null;

  @ApiProperty({ type: String, nullable: true })
  quantity: string | null;

  @ApiProperty({ type: String, nullable: true })
  unitCost: string | null;
}
