import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { IsCalendarDate } from '../../../shared/time/decorators/is-calendar-date.validator.js';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { IsOptionalProductPurpose } from '../../products/decorators/is-optional-product-purpose.decorator.js';
import { ProductPurpose } from '../../products/enums/product-purpose.enum.js';
import { InventoryDocumentOrderBy } from '../enums/inventory-document-order-by.enum.js';
import { InventoryDocumentStatus } from '../enums/inventory-document-status.enum.js';
import { InventoryDocumentType } from '../enums/inventory-document-type.enum.js';

export class InventoryDocumentSearchRequestDto extends PaginationRequestDto<InventoryDocumentOrderBy> {
  @ApiProperty({ type: String, maxLength: 100, required: false })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiProperty({ enum: InventoryDocumentType, required: false })
  @IsOptional()
  @IsEnum(InventoryDocumentType)
  type?: InventoryDocumentType;

  @ApiProperty({ enum: InventoryDocumentStatus, required: false })
  @IsOptional()
  @IsEnum(InventoryDocumentStatus)
  status?: InventoryDocumentStatus;

  @ApiProperty({ type: String, format: 'date', required: false })
  @IsOptional()
  @IsCalendarDate()
  from?: string;

  @ApiProperty({ type: String, format: 'date', required: false })
  @IsOptional()
  @IsCalendarDate()
  to?: string;

  @ApiProperty({ type: String, format: 'uuid', required: false })
  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @IsOptionalProductPurpose()
  purpose?: ProductPurpose;

  @ApiProperty({ enum: InventoryDocumentOrderBy, required: false })
  @IsOptional()
  @IsEnum(InventoryDocumentOrderBy)
  declare orderBy?: InventoryDocumentOrderBy;
}
