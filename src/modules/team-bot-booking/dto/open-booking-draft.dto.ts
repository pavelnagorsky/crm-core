import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID, Matches } from 'class-validator';
import regularExpressions from '../../../shared/regular-expressions.js';
import { IsCalendarDate } from '../../../shared/time/decorators/is-calendar-date.validator.js';

/** What is known when the person presses «Записать». */
export class OpenBookingDraftDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  locationId: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'From a client card' })
  @IsOptional()
  @IsUUID()
  clientId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      '«Записать ещё раз»: the client, the services and the master of this booking, those that are still there',
  })
  @IsOptional()
  @IsUUID()
  bookingId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'From a day or a free window of a master',
  })
  @IsOptional()
  @IsUUID()
  staffId?: string;

  @ApiPropertyOptional({ example: '2026-12-05' })
  @IsOptional()
  @IsCalendarDate()
  day?: string;

  @ApiPropertyOptional({
    example: '14:00',
    description: 'Start of the free window',
  })
  @IsOptional()
  @Matches(regularExpressions.time)
  from?: string;

  @ApiPropertyOptional({
    example: '16:30',
    description: 'End of the free window',
  })
  @IsOptional()
  @Matches(regularExpressions.timeOrDayEnd)
  to?: string;
}
