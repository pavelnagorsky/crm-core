import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsBookingChannelDto } from './analytics-booking-channel.dto.js';

export class AnalyticsBookingChannelsDto {
  @ApiProperty({
    type: [AnalyticsBookingChannelDto],
    description:
      'Bookings by the time they were made. Every channel is listed, empty ones with zeros',
  })
  rows: AnalyticsBookingChannelDto[];

  @ApiProperty({
    type: Number,
    description: 'Booking page, widget and Telegram bot, share of all, percent',
  })
  selfBookedPct: number;

  @ApiProperty({
    type: Number,
    description:
      'Online bookings made after 20:00 or on a weekend (location clock), share of online, percent',
  })
  onlineOffHoursPct: number;
}
