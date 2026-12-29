import { ApiProperty } from '@nestjs/swagger';
import { DraftDayDto } from './draft-day.dto.js';

export class DraftTimesStepDto {
  @ApiProperty({
    type: () => DraftDayDto,
    isArray: true,
    description: 'Two weeks in a row with the chosen day',
  })
  days: DraftDayDto[];

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-12-05',
    description:
      'The shown day; null: nothing is free in these weeks and no day is chosen',
  })
  day: string | null;

  @ApiProperty({ type: String, isArray: true, example: ['14:00', '14:30'] })
  times: string[];

  @ApiProperty({
    description:
      'Only the times of the free window the booking was started from',
  })
  inWindow: boolean;

  @ApiProperty({ description: 'There is more than one master to choose from' })
  canChooseStaff: boolean;
}
