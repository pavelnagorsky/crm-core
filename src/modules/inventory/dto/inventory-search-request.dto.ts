import { ApiProperty } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { ParseBoolean } from '../../../shared/transforms/parse-boolean.transform.js';
import { ToArray } from '../../../shared/transforms/to-array.transform.js';
import { IsOptionalProductPurpose } from '../../products/decorators/is-optional-product-purpose.decorator.js';
import { ProductPurpose } from '../../products/enums/product-purpose.enum.js';
import { InventorySearchOrderBy } from '../enums/inventory-search-order-by.enum.js';

export class InventorySearchRequestDto extends PaginationRequestDto<InventorySearchOrderBy> {
  @ApiProperty({ type: String, required: false })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  search?: string;

  @ApiProperty({
    type: [String],
    format: 'uuid',
    required: false,
    description:
      'Filter by products. Repeat the key: ?productIds=UUID1&productIds=UUID2. A single value is accepted as a one-element array.',
  })
  @IsOptional()
  @ToArray()
  @IsArray()
  @IsUUID('all', { each: true })
  productIds?: string[];

  @IsOptionalProductPurpose()
  purpose?: ProductPurpose;

  @ApiProperty({
    type: [String],
    format: 'uuid',
    required: false,
    description: 'Filter by product categories. Repeat the key.',
  })
  @IsOptional()
  @ToArray()
  @IsArray()
  @IsUUID('all', { each: true })
  categoryIds?: string[];

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    description: 'Only products received from this supplier (posted receipts).',
  })
  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @ApiProperty({
    type: Boolean,
    required: false,
    description:
      'true: stock on hand with no sales and no write-offs for 90 days. false: the rest.',
  })
  @IsOptional()
  @ParseBoolean()
  @IsBoolean()
  deadStock?: boolean;

  @ApiProperty({ type: Boolean, required: false })
  @IsOptional()
  @ParseBoolean()
  @IsBoolean()
  lowStock?: boolean;

  @ApiProperty({ type: Boolean, required: false })
  @IsOptional()
  @ParseBoolean()
  @IsBoolean()
  outOfStock?: boolean;

  @ApiProperty({ enum: InventorySearchOrderBy, required: false })
  @IsOptional()
  @IsEnum(InventorySearchOrderBy)
  declare orderBy?: InventorySearchOrderBy;
}
