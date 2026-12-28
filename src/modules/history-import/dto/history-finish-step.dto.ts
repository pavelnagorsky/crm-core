import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsEnum, IsOptional, ValidateNested } from 'class-validator';
import { OrderProductItemDto } from '../../orders/dto/order-product-item.dto.js';
import { PaymentDetailsDto } from '../../payments/dto/payment-details.dto.js';
import { HistoryFinishStatus } from '../enums/history-finish-status.enum.js';

export class HistoryFinishStepDto {
  @ApiProperty({ enum: HistoryFinishStatus, enumName: 'HistoryFinishStatus' })
  @IsEnum(HistoryFinishStatus)
  status: HistoryFinishStatus;

  @ApiProperty({
    type: () => OrderProductItemDto,
    isArray: true,
    required: false,
    description: 'Bought at the visit; needs a payment.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => OrderProductItemDto)
  products?: OrderProductItemDto[];

  @ApiProperty({
    type: () => PaymentDetailsDto,
    required: false,
    description: 'Passed over when nothing is due, for example an abonement covers the visit.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => PaymentDetailsDto)
  payment?: PaymentDetailsDto;
}
