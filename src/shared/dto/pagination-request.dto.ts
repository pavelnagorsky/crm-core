import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { OrderDirection } from '../enums/order-direction.enum.js';

export class PaginationRequestDto<OrderBy extends string = string> {
  @ApiProperty({ type: Number, default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiProperty({ type: Number, default: 25 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 25;

  @ApiProperty({ type: String, required: false })
  @IsOptional()
  @IsString()
  orderBy?: OrderBy;

  @ApiProperty({
    enum: OrderDirection,
    default: OrderDirection.DESC,
    required: false,
  })
  @IsOptional()
  @IsEnum(OrderDirection)
  orderDirection?: OrderDirection = OrderDirection.DESC;
}
