import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDateString,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { ParseBoolean } from '../../../shared/transforms/parse-boolean.transform.js';
import { IsCalendarDate } from '../../../shared/time/decorators/is-calendar-date.validator.js';

export class OrderStatusCountsRequestDto {
  @ApiProperty({ type: String, required: false })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  search?: string;

  @ApiProperty({ type: String, format: 'uuid', required: false })
  @IsOptional()
  @IsUUID()
  orderId?: string;

  @ApiProperty({ type: String, format: 'uuid', required: false })
  @IsOptional()
  @IsUUID()
  clientId?: string;

  @ApiProperty({ type: String, format: 'uuid', required: false })
  @IsOptional()
  @IsUUID()
  bookingId?: string;

  @ApiProperty({ type: String, format: 'date-time', required: false })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiProperty({ type: String, format: 'date-time', required: false })
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiProperty({
    type: String,
    format: 'date',
    required: false,
    description:
      'First order day (YYYY-MM-DD) in the location timezone, inclusive. Filters by occurredAt',
  })
  @IsOptional()
  @IsCalendarDate()
  dateFrom?: string;

  @ApiProperty({
    type: String,
    format: 'date',
    required: false,
    description:
      'Last order day (YYYY-MM-DD) in the location timezone, inclusive. Filters by occurredAt',
  })
  @IsOptional()
  @IsCalendarDate()
  dateTo?: string;

  @ApiProperty({
    type: Boolean,
    required: false,
    description:
      'Only active orders of the payment tracking period with something due and no payment mark',
  })
  @IsOptional()
  @ParseBoolean()
  @IsBoolean()
  paymentUnmarked?: boolean;
}
