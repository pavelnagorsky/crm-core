import { ApiProperty } from '@nestjs/swagger';
import { CalendarEventRepeatType } from '@prisma/client';
import {
  IsArray,
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { ToArray } from '../../../shared/transforms/to-array.transform.js';
import { IsLocalDateTime } from '../../../shared/time/decorators/is-local-date-time.validator.js';

/** The block as the editor would save it: the same fields as creating one. */
export class BlockConflictsRequestDto {
  @ApiProperty({
    type: String,
    description: 'Location wall time without offset',
  })
  @IsLocalDateTime()
  startDateTime: string;

  @ApiProperty({
    type: String,
    description: 'Location wall time without offset',
  })
  @IsLocalDateTime()
  endDateTime: string;

  @ApiProperty({
    type: [String],
    format: 'uuid',
    required: false,
    description:
      'Staff of the block. Repeat the key: ?staffIds=UUID1&staffIds=UUID2. Omit for a block of the whole location.',
  })
  @IsOptional()
  @ToArray()
  @IsArray()
  @IsUUID('all', { each: true })
  staffIds?: string[];

  @ApiProperty({
    enum: CalendarEventRepeatType,
    default: CalendarEventRepeatType.NONE,
  })
  @IsEnum(CalendarEventRepeatType)
  repeatType: CalendarEventRepeatType;

  @ApiProperty({
    type: String,
    maxLength: 7,
    required: false,
    description: '7-char bitmask for days of week, e.g. 1111100',
  })
  @IsOptional()
  @ValidateIf((o) => o.repeatType !== CalendarEventRepeatType.NONE)
  @IsString()
  @MaxLength(7)
  daysMask?: string;

  @ApiProperty({
    type: String,
    required: false,
    description:
      'Repeat until date YYYY-MM-DD. A repeat is checked 90 days ahead at most.',
  })
  @IsOptional()
  @IsDateString()
  repeatUntil?: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    description:
      'The block being edited: the dates its series already skips stay skipped.',
  })
  @IsOptional()
  @IsUUID()
  excludeEventId?: string;
}
