import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import { AbonementOrderBy } from '../enums/abonement-order-by.enum.js';
import { AbonementStatusFilter } from '../enums/abonement-status-filter.enum.js';
import { AbonementFilter } from '../interfaces/abonement-filter.interface.js';

/** The list filters of the export: the same search, without a page. */
export class AbonementExportRequestDto implements AbonementFilter {
  @ApiProperty({ type: String, required: false })
  @IsOptional()
  @IsString()
  @TrimString()
  @MaxLength(100)
  search?: string;

  @ApiProperty({ enum: AbonementStatusFilter, enumName: 'AbonementStatusFilter', required: false })
  @IsOptional()
  @IsEnum(AbonementStatusFilter)
  status?: AbonementStatusFilter;

  @ApiProperty({ type: String, format: 'uuid', required: false })
  @IsOptional()
  @IsUUID()
  templateId?: string;

  @ApiProperty({ type: String, format: 'uuid', required: false })
  @IsOptional()
  @IsUUID()
  locationId?: string;

  @ApiProperty({ type: String, format: 'uuid', required: false })
  @IsOptional()
  @IsUUID()
  clientId?: string;

  @ApiProperty({ enum: AbonementOrderBy, enumName: 'AbonementOrderBy', required: false })
  @IsOptional()
  @IsEnum(AbonementOrderBy)
  orderBy?: AbonementOrderBy;

  @ApiProperty({ enum: OrderDirection, enumName: 'OrderDirection', required: false })
  @IsOptional()
  @IsEnum(OrderDirection)
  orderDirection?: OrderDirection;
}
