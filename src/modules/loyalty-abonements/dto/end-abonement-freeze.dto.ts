import { ApiProperty } from '@nestjs/swagger';
import { IsCalendarDate } from '../../../shared/time/decorators/is-calendar-date.validator.js';

export class EndAbonementFreezeDto {
  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-12-14',
    description:
      'The new last frozen day: not before the day before the freeze start (that day cancels a freeze that has not begun: 0 days, not counted in the limits) and not after its current end (400 VALIDATION_ERROR { field: endDate }).',
  })
  @IsCalendarDate()
  endDate: string;
}
