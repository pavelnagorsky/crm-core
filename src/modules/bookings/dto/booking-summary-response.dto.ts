import { ApiProperty } from '@nestjs/swagger';
import { BookingSummary } from '../interfaces/booking-summary.interface.js';
import { BookingStatusCountResponseDto } from './booking-status-count-response.dto.js';
import { BookingSummaryDayDto } from './booking-summary-day.dto.js';
import { BookingSummaryNextDayDto } from './booking-summary-next-day.dto.js';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';

export class BookingSummaryResponseDto {
  @ApiProperty({ type: BookingStatusCountResponseDto, isArray: true })
  statusCounts: BookingStatusCountResponseDto[];

  @ApiProperty({ type: Number })
  count: number;

  @ApiPrice({
    description:
      'Expected service revenue, excluding cancelled visits and no-shows.',
  })
  servicesTotal: string;

  @ApiPrice({ description: 'Revenue of completed visits.' })
  completedTotal: string;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Capacity load for the requested date range, when it is at most 62 days.',
  })
  loadPercent: number | null;

  @ApiProperty({ type: BookingSummaryDayDto, isArray: true })
  days: BookingSummaryDayDto[];

  @ApiProperty({ type: BookingSummaryNextDayDto, nullable: true })
  nextDay: BookingSummaryNextDayDto | null;

  static fromSummary(summary: BookingSummary): BookingSummaryResponseDto {
    return Object.assign(new BookingSummaryResponseDto(), {
      statusCounts: summary.statusCounts.map((count) =>
        Object.assign(new BookingStatusCountResponseDto(), count),
      ),
      count: summary.count,
      servicesTotal: MoneyUtils.format(summary.servicesTotal),
      completedTotal: MoneyUtils.format(summary.completedTotal),
      loadPercent: summary.loadPercent,
      days: summary.days.map((day) =>
        Object.assign(new BookingSummaryDayDto(), {
          ...day,
          servicesTotal: MoneyUtils.format(day.servicesTotal),
        }),
      ),
      nextDay: summary.nextDay
        ? Object.assign(new BookingSummaryNextDayDto(), summary.nextDay)
        : null,
    });
  }
}
