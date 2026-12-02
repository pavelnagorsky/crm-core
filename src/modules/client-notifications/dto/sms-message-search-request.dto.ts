import { ApiProperty } from '@nestjs/swagger';
import { SmsMessageKind, SmsMessageStatus } from '@prisma/client';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { IsCalendarDate } from '../../../shared/time/decorators/is-calendar-date.validator.js';

/** The SMS log of a location, newest first. */
export class SmsMessageSearchRequestDto extends PaginationRequestDto {
  @ApiProperty({
    type: String,
    example: '2026-12-01',
    description: 'First day, location time, by the moment the SMS was created',
  })
  @IsCalendarDate()
  from: string;

  @ApiProperty({
    type: String,
    example: '2026-12-31',
    description: 'Last day, inclusive',
  })
  @IsCalendarDate()
  to: string;

  @ApiProperty({
    enum: SmsMessageKind,
    enumName: 'SmsMessageKind',
    required: false,
  })
  @IsOptional()
  @IsEnum(SmsMessageKind)
  kind?: SmsMessageKind;

  @ApiProperty({
    enum: SmsMessageStatus,
    enumName: 'SmsMessageStatus',
    required: false,
  })
  @IsOptional()
  @IsEnum(SmsMessageStatus)
  status?: SmsMessageStatus;

  @ApiProperty({
    type: String,
    required: false,
    description:
      'Client name or phone; 3 or more digits also match the phone by digits',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
