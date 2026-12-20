import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsInt,
  IsOptional,
  Max,
  Min,
} from 'class-validator';
import { IsCalendarDate } from '../../../shared/time/decorators/is-calendar-date.validator.js';

export class GroupSessionRepeatDto {
  @ApiProperty({
    type: [Number],
    example: [2, 4],
    description: 'Weekdays, 1 = Monday ... 7 = Sunday',
  })
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  weekdays: number[];

  @ApiPropertyOptional({
    type: String,
    format: 'date',
    nullable: true,
    description: 'The last day, inclusive; empty - no end date',
  })
  @IsOptional()
  @IsCalendarDate()
  until?: string | null;
}
