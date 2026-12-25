import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import { IsCalendarDate } from '../../../shared/time/decorators/is-calendar-date.validator.js';

export class SendRequestCardsDto {
  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  locationId: string;

  @ApiProperty({
    type: String,
    example: '2026-12-05',
    description: 'Day in the location time zone',
  })
  @IsCalendarDate()
  day: string;
}
