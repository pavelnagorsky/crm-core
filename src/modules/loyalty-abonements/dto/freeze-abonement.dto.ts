import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import { IsCalendarDate } from '../../../shared/time/decorators/is-calendar-date.validator.js';
import { ABONEMENT_REASON_MAX_LENGTH } from '../constants/loyalty-abonements.constants.js';

export class FreezeAbonementDto {
  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-12-10',
    description:
      'First frozen day in the zone of the abonement: not before today, not after the last day (400 VALIDATION_ERROR { field: startDate }).',
  })
  @IsCalendarDate()
  startDate: string;

  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-12-20',
    description: 'Last frozen day, inclusive, not before startDate.',
  })
  @IsCalendarDate()
  endDate: string;

  @ApiProperty({
    type: String,
    maxLength: ABONEMENT_REASON_MAX_LENGTH,
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @TrimString()
  @MaxLength(ABONEMENT_REASON_MAX_LENGTH)
  reason?: string | null;
}
