import { ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';

export class BrandsWithoutSubscriptionRequestDto extends PickType(
  PaginationRequestDto,
  ['page', 'pageSize'],
) {
  @ApiPropertyOptional({
    maxLength: 100,
    description:
      'Name, legal name or taxpayer number of the business, name, email or phone of its owner; partial match',
  })
  @TrimString()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
