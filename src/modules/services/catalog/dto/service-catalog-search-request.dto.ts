import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  MaxLength,
} from 'class-validator';
import { PaginationRequestDto } from '../../../../shared/dto/pagination-request.dto.js';
import { ParseBoolean } from '../../../../shared/transforms/parse-boolean.transform.js';
import { ServiceCatalogKind } from '../../enums/service-catalog-kind.enum.js';
import { ServiceSearchOrderBy } from '../../enums/service-search-order-by.enum.js';
import { ServiceStatus } from '../../enums/service-status.enum.js';

export class ServiceCatalogSearchRequestDto extends PaginationRequestDto<ServiceSearchOrderBy> {
  /** The CRM picks services for price rules and bundles from one page of up to 500. */
  @ApiProperty({ type: Number, default: 25, maximum: 500 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  override pageSize: number = 25;

  @ApiProperty({
    type: String,
    required: false,
    description: 'Title or description',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  search?: string;

  @ApiProperty({ type: String, required: false, nullable: true })
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiProperty({
    enum: ServiceStatus,
    enumName: 'ServiceStatus',
    required: false,
  })
  @IsOptional()
  @IsEnum(ServiceStatus)
  status?: ServiceStatus;

  @ApiProperty({
    enum: ServiceSearchOrderBy,
    enumName: 'ServiceSearchOrderBy',
    required: false,
  })
  @IsOptional()
  @IsEnum(ServiceSearchOrderBy)
  declare orderBy?: ServiceSearchOrderBy;

  @ApiProperty({
    enum: ServiceCatalogKind,
    enumName: 'ServiceCatalogKind',
    required: false,
    description: 'Omit to return services and bundles together',
  })
  @IsOptional()
  @IsEnum(ServiceCatalogKind)
  kind?: ServiceCatalogKind;

  /** Pickers load all rows at once. */
  @ApiProperty({
    type: Boolean,
    required: false,
    description: 'All rows at once, ignoring the page',
  })
  @IsOptional()
  @IsBoolean()
  @ParseBoolean()
  isExport?: boolean;
}
