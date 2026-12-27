import { ApiProperty, PickType } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { AnalyticsLeadList } from '../enums/analytics-lead-list.enum.js';

export class PlatformAnalyticsLeadsRequestDto extends PickType(
  PaginationRequestDto,
  ['page', 'pageSize'],
) {
  @ApiProperty({ enum: AnalyticsLeadList, enumName: 'AnalyticsLeadList' })
  @IsEnum(AnalyticsLeadList)
  list: AnalyticsLeadList;
}
