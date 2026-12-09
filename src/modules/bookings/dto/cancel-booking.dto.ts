import { ApiProperty } from '@nestjs/swagger';
import { PayrollNoteField } from '../../../shared/decorators/payroll-note-field.decorator.js';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import { CancellationInitiator } from '../enums/cancellation-initiator.enum.js';

export class CancelBookingDto {
  @ApiProperty({
    type: String,
    maxLength: 1000,
    required: false,
    nullable: true,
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
    description:
      'Who decided to cancel: the client (called the salon) or the salon. A cancellation by the client link is always CLIENT.',
  })
  @IsOptional()
  @IsEnum(CancellationInitiator)
  initiator?: CancellationInitiator;

  @PayrollNoteField()
  payrollNote?: string;
}
