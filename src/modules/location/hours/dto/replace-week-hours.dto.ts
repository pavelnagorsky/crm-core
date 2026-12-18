import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, ValidateNested } from 'class-validator';
import { HoursDayDto } from './hours-day.dto.js';

export class ReplaceWeekHoursDto {
  @ApiProperty({ type: () => HoursDayDto, isArray: true, description: 'The whole week; a missing weekday is closed' })
  @IsArray()
  @ArrayMaxSize(7)
  @ValidateNested({ each: true })
  @Type(() => HoursDayDto)
  week: HoursDayDto[];
}
