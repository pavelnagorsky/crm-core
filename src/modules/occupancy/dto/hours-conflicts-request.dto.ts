import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { HoursDayDto } from '../../location/hours/dto/hours-day.dto.js';
import { ExactlyOneHoursChange } from '../decorators/exactly-one-hours-change.decorator.js';
import { HoursConflictOverrideDto } from './hours-conflict-override.dto.js';

/** One edit of the hours, not saved yet: the week, one special hours or the removal of one. */
@ExactlyOneHoursChange()
export class HoursConflictsRequestDto {
  @ApiPropertyOptional({ type: () => HoursDayDto, isArray: true, description: 'The whole new week' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(7)
  @ValidateNested({ each: true })
  @Type(() => HoursDayDto)
  week?: HoursDayDto[];

  @ApiPropertyOptional({ type: () => HoursConflictOverrideDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => HoursConflictOverrideDto)
  override?: HoursConflictOverrideDto;

  @ApiPropertyOptional({ type: String, format: 'uuid', description: 'Special hours to delete' })
  @IsOptional()
  @IsUUID()
  deleteOverrideId?: string;
}
