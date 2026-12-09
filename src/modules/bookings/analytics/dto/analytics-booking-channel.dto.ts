import { ApiProperty } from '@nestjs/swagger';
import { BookingReportChannel } from '../../enums/booking-report-channel.enum.js';

export class AnalyticsBookingChannelDto {
  @ApiProperty({ enum: BookingReportChannel })
  channel: BookingReportChannel;

  @ApiProperty({ type: Number })
  count: number;

  @ApiProperty({ type: Number, description: 'Share of the bookings made in the period, percent' })
  sharePct: number;

  @ApiProperty({ type: Number, description: 'Share of this channel\'s bookings that were cancelled, percent' })
  cancelPct: number;
}
