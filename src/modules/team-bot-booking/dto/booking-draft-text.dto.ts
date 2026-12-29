import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import regularExpressions from '../../../shared/regular-expressions.js';
import { IsCalendarDate } from '../../../shared/time/decorators/is-calendar-date.validator.js';
import { TYPED_LENGTH } from '../constants/team-bot-booking.constants.js';

export class BookingDraftTextDto {
  @ApiProperty({ minLength: 1, maxLength: TYPED_LENGTH })
  @IsString()
  @MinLength(1)
  @MaxLength(TYPED_LENGTH)
  text: string;

  @ApiPropertyOptional({
    example: '2026-12-05',
    description: 'The day the bot has read in the text',
  })
  @IsOptional()
  @IsCalendarDate()
  day?: string;

  @ApiPropertyOptional({
    example: '15:00',
    description: 'The time the bot has read in the text',
  })
  @IsOptional()
  @Matches(regularExpressions.time)
  time?: string;
}
