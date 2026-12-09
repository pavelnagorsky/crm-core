import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { ParseBoolean } from '../../../shared/transforms/parse-boolean.transform.js';
import { IsOptionalProductPurpose } from '../../products/decorators/is-optional-product-purpose.decorator.js';
import { ProductPurpose } from '../../products/enums/product-purpose.enum.js';

/** The pick of products for a count sheet. Not paged: the answer is every row, up to 2000. */
export class InventoryCountSheetRequestDto {
  @IsOptionalProductPurpose()
  purpose?: ProductPurpose;

  @ApiProperty({
    type: Boolean,
    required: false,
    description: 'true: only products at or below the minimum stock.',
  })
  @IsOptional()
  @ParseBoolean()
  @IsBoolean()
  lowStock?: boolean;

  @ApiProperty({
    type: Boolean,
    required: false,
    description: 'All rows at once, ignoring the page. The sheet is never paged.',
  })
  @IsOptional()
  @ParseBoolean()
  @IsBoolean()
  isExport?: boolean;
}
