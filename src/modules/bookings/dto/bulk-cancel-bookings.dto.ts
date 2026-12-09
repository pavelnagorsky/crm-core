import { ApiProperty } from '@nestjs/swagger';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import { CancellationInitiator } from '../enums/cancellation-initiator.enum.js';
import { BulkBookingIdsDto } from './bulk-booking-ids.dto.js';

export class BulkCancelBookingsDto extends BulkBookingIdsDto {
  @ApiProperty({
    type: String,
    maxLength: 1000,
    required: false,
    description: 'One reason for every booking',
  })
  @IsOptional()
  @TrimString()
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason?: string;

  @ApiProperty({
    enum: CancellationInitiator,
    enumName: 'CancellationInitiator',
    required: false,
    default: CancellationInitiator.SALON,
  })
  @IsOptional()
  @IsEnum(CancellationInitiator)
  initiator?: CancellationInitiator;
}
