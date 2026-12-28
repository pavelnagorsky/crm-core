import { ApiProperty, IntersectionType } from '@nestjs/swagger';
import { PlatformRequestStatus } from '@prisma/client';
import { IsEnum, IsOptional } from 'class-validator';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { PlatformRequestOrderBy } from '../enums/platform-request-order-by.enum.js';
import { PlatformRequestsFilterDto } from './platform-requests-filter.dto.js';

export class PlatformRequestsRequestDto extends IntersectionType(
  PlatformRequestsFilterDto,
  PaginationRequestDto<PlatformRequestOrderBy>,
) {
  @ApiProperty({
    enum: PlatformRequestStatus,
    enumName: 'PlatformRequestStatus',
    required: false,
  })
  @IsOptional()
  @IsEnum(PlatformRequestStatus)
  status?: PlatformRequestStatus;

  @ApiProperty({
    enum: PlatformRequestOrderBy,
    enumName: 'PlatformRequestOrderBy',
    default: PlatformRequestOrderBy.CREATED_AT,
    required: false,
  })
  @IsOptional()
  @IsEnum(PlatformRequestOrderBy)
  declare orderBy?: PlatformRequestOrderBy;
}
