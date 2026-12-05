import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import { OrderTargetStatus } from '../enums/order-target-status.enum.js';

export class UpdateOrderStatusDto {
  @ApiProperty({ enum: OrderTargetStatus, enumName: 'OrderTargetStatus' })
  @IsEnum(OrderTargetStatus)
  status: OrderTargetStatus;

  @ApiProperty({ type: String, maxLength: 500, required: false })
  @IsOptional()
  @IsString()
  @TrimString()
  @MaxLength(500)
  reason?: string;

  @ApiProperty({
    type: String,
    maxLength: 500,
    required: false,
    description:
      'Note for the masters whose commission the change corrects, for example when the sale is in a closed payroll period. Goes on their correction rows in payroll.',
  })
  @IsOptional()
  @IsString()
  @TrimString()
  @MaxLength(500)
  payrollNote?: string;
}
