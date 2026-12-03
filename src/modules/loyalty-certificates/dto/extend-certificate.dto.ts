import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import { IsCalendarDate } from '../../../shared/time/decorators/is-calendar-date.validator.js';
import { CERTIFICATE_REASON_MAX_LENGTH } from '../constants/loyalty-certificates.constants.js';

export class ExtendCertificateDto {
  @ApiProperty({
    type: String,
    format: 'date',
    example: '2027-06-30',
    description:
      'The new last valid day: later than the current one (400 CERTIFICATE_EXTEND_NOT_LATER), not before today, not more than 3 years from today (400 VALIDATION_ERROR { field: validUntil }). An expired certificate gets back the balance that burnt.',
  })
  @IsCalendarDate()
  validUntil: string;

  @ApiProperty({ type: String, minLength: 1, maxLength: CERTIFICATE_REASON_MAX_LENGTH })
  @IsString()
  @TrimString()
  @IsNotEmpty()
  @MaxLength(CERTIFICATE_REASON_MAX_LENGTH)
  reason: string;
}
