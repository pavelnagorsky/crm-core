import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { IsCalendarDate } from '../../../../shared/time/decorators/is-calendar-date.validator.js';
import { HOURS_OVERRIDE_LABEL_MAX_LENGTH } from '../constants/location-hours.constants.js';
import { HoursOverrideText } from '../interfaces/hours-override-text.interface.js';
import { HoursDayDto } from './hours-day.dto.js';

export class HoursOverrideInputDto implements HoursOverrideText {
  @ApiProperty({ type: String, format: 'date', example: '2026-12-31' })
  @IsCalendarDate()
  dateFrom: string;

  @ApiPropertyOptional({
    type: String,
    format: 'date',
    nullable: true,
    description: 'Inclusive, not in the past; empty - from dateFrom on',
  })
  @IsOptional()
  @IsCalendarDate()
  dateTo?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: HOURS_OVERRIDE_LABEL_MAX_LENGTH, example: 'Новый год' })
  @IsOptional()
  @IsString()
  @MaxLength(HOURS_OVERRIDE_LABEL_MAX_LENGTH)
  label?: string | null;

  @ApiProperty({ type: () => HoursDayDto, isArray: true, description: 'Open weekdays; empty - closed all the time' })
  @IsArray()
  @ArrayMaxSize(7)
  @ValidateNested({ each: true })
  @Type(() => HoursDayDto)
  days: HoursDayDto[];
}
