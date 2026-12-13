import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';
import { MAILING_FREQUENCY_MAX, MAILING_FREQUENCY_MIN } from '../constants/mailing.constants.js';

export class UpdateMailingSettingsDto {
  @ApiProperty({ type: Number, minimum: MAILING_FREQUENCY_MIN, maximum: MAILING_FREQUENCY_MAX })
  @IsInt()
  @Min(MAILING_FREQUENCY_MIN)
  @Max(MAILING_FREQUENCY_MAX)
  frequencyDays: number;
}
