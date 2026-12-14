import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsWeek } from '../services/analytics-week.service.js';

const money = (value: { toFixed(digits: number): string }) => +value.toFixed(2);

export class AnalyticsWeekDayDto {
  @ApiProperty({ type: String, description: 'YYYY-MM-DD in the location zone, Monday first' })
  date: string;

  @ApiProperty({
    type: Number,
    description: 'Revenue of the day by the analytics rule; 0 for the days ahead',
  })
  earned: number;

  @ApiProperty({
    type: Number,
    description: 'Services of pending and confirmed visits; 0 for the days that passed',
  })
  booked: number;

  @ApiProperty({
    type: Number,
    description: 'Free minutes of the masters that day from now on; 0 for the days that passed',
  })
  freeMinutes: number;
}

/** How the current week goes: earned so far, booked ahead, the usual week, free time left. */
export class AnalyticsWeekDto {
  @ApiProperty({ type: String })
  currency: string;

  @ApiProperty({ type: [AnalyticsWeekDayDto], description: 'Monday to Sunday of this week' })
  days: AnalyticsWeekDayDto[];

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Average revenue of the full weeks before this one (at most 4) that started on or after the first day with data; null before the first such week',
  })
  usual: number | null;

  @ApiProperty({ type: Number, description: 'Full weeks in `usual`, 0-4' })
  usualWeeks: number;

  static fromWeek(week: AnalyticsWeek): AnalyticsWeekDto {
    return {
      currency: week.currency,
      days: week.days.map((day) => ({
        date: day.date,
        earned: money(day.earned),
        booked: money(day.booked),
        freeMinutes: day.freeMinutes,
      })),
      usual: week.usual ? money(week.usual.amount) : null,
      usualWeeks: week.usual?.weeks ?? 0,
    };
  }
}
