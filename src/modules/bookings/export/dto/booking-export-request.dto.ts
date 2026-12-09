import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { OrderDirection } from '../../../../shared/enums/order-direction.enum.js';
import { BookingSearchFilterDto } from '../../dto/booking-search-filter.dto.js';
import { BookingSearchOrderBy } from '../../enums/booking-search-order-by.enum.js';

export class BookingExportRequestDto extends BookingSearchFilterDto {
  @ApiProperty({ enum: BookingSearchOrderBy, required: false })
  @IsOptional()
  @IsEnum(BookingSearchOrderBy)
  orderBy?: BookingSearchOrderBy;

  @ApiProperty({ enum: OrderDirection, required: false })
  @IsOptional()
  @IsEnum(OrderDirection)
  orderDirection?: OrderDirection;
}
