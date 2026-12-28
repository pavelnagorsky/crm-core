import { ApiProperty, IntersectionType, PickType } from '@nestjs/swagger';
import { BusinessType } from '@prisma/client';
import { IsEnum, IsOptional } from 'class-validator';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { PlatformAnalyticsRequestDto } from './platform-analytics-request.dto.js';

export class PlatformAnalyticsServicesRequestDto extends IntersectionType(
  PlatformAnalyticsRequestDto,
  PickType(PaginationRequestDto, ['page', 'pageSize']),
) {
  @ApiProperty({
    enum: BusinessType,
    enumName: 'BusinessType',
    required: false,
    description: 'Only of businesses of this kind',
  })
  @IsOptional()
  @IsEnum(BusinessType)
  businessType?: BusinessType;
}
