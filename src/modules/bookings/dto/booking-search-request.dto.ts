import { ApiProperty, IntersectionType } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { BookingSearchOrderBy } from '../enums/booking-search-order-by.enum.js';
import { BookingSearchFilterDto } from './booking-search-filter.dto.js';

export class BookingSearchRequestDto extends IntersectionType(
  BookingSearchFilterDto,
  PaginationRequestDto,
) {
  @ApiProperty({ enum: BookingSearchOrderBy, required: false })
  @IsOptional()
  @IsEnum(BookingSearchOrderBy)
  declare orderBy?: BookingSearchOrderBy;
}
