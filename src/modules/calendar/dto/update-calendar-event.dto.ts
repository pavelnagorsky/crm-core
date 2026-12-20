import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { CalendarEventRepeatType } from '@prisma/client';
import { ParseBoolean } from '../../../shared/transforms/parse-boolean.transform.js';
import { IsLocalDateTime } from '../../../shared/time/decorators/is-local-date-time.validator.js';

export class UpdateCalendarEventDto {
  @ApiProperty({
    type: Boolean,
    description:
      'true updates only this occurrence; false updates the entire event',
  })
  @ParseBoolean()
  @IsBoolean()
  thisOnly: boolean;

  @ApiProperty({
    type: String,
    maxLength: 100,
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  reason?: string;

  @ApiProperty({
    type: String,
    maxLength: 255,
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  title?: string;

  @ApiProperty({
    type: String,
    maxLength: 1000,
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @ApiProperty({
    type: String,
    description: 'Location wall time without offset',
    example: '2026-10-01T09:00:00',
  })
  @IsLocalDateTime()
  startDateTime: string;

  @ApiProperty({
    type: String,
    description: 'Location wall time without offset',
    example: '2026-10-01T18:00:00',
  })
  @IsLocalDateTime()
  endDateTime: string;

  @ApiProperty({ enum: CalendarEventRepeatType })
  @IsEnum(CalendarEventRepeatType)
  repeatType: CalendarEventRepeatType;

  @ApiProperty({ type: String, maxLength: 7, required: false, nullable: true })
  @IsOptional()
  @ValidateIf((o) => o.repeatType !== CalendarEventRepeatType.NONE)
  @IsString()
  @MaxLength(7)
  daysMask?: string;

  @ApiProperty({
    type: String,
    required: false,
    nullable: true,
    description:
      'Repeat until date YYYY-MM-DD. Omit for indefinite repetition.',
  })
  @IsOptional()
  @IsDateString()
  repeatUntil?: string;

  @ApiProperty({
    type: String,
    required: false,
    nullable: true,
    description: 'Staff member UUID, or null for business-wide',
  })
  @IsOptional()
  @IsUUID()
  staffId?: string | null;

  @ApiProperty({
    type: String,
    required: false,
    nullable: true,
    description:
      'Required when thisOnly is true — the specific occurrence date YYYY-MM-DD',
  })
  @ValidateIf((o) => o.thisOnly === true)
  @IsDateString()
  occurrenceDate?: string;
}
