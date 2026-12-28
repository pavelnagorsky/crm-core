import { ApiProperty, IntersectionType } from '@nestjs/swagger';
import { PlatformBusinessStage } from '@prisma/client';
import { IsEnum, IsOptional } from 'class-validator';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { PlatformBusinessOrderBy } from '../enums/platform-business-order-by.enum.js';
import { PlatformBusinessFilterDto } from './platform-business-filter.dto.js';

export class PlatformBusinessesRequestDto extends IntersectionType(
  PlatformBusinessFilterDto,
  PaginationRequestDto<PlatformBusinessOrderBy>,
) {
  @ApiProperty({
    enum: PlatformBusinessOrderBy,
    enumName: 'PlatformBusinessOrderBy',
    default: PlatformBusinessOrderBy.CREATED_AT,
    required: false,
  })
  @IsOptional()
  @IsEnum(PlatformBusinessOrderBy)
  declare orderBy?: PlatformBusinessOrderBy;

  @ApiProperty({
    enum: PlatformBusinessStage,
    enumName: 'PlatformBusinessStage',
    required: false,
  })
  @IsOptional()
  @IsEnum(PlatformBusinessStage)
  stage?: PlatformBusinessStage;
}
