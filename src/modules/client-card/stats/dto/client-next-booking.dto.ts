import { ApiProperty } from '@nestjs/swagger';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { ClientNextBookingStats } from '../interfaces/client-next-booking-stats.interface.js';

export class ClientNextBookingDto {
  @ApiProperty({ type: String })
  id: string;

  @ApiProperty({ type: String })
  locationId: string;

  @ApiProperty({ type: String })
  locationName: string;

  @ApiProperty({ type: String, example: 'Europe/Minsk' })
  timezone: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startAt: string;

  @ApiProperty({ type: String, isArray: true })
  services: string[];

  @ApiProperty({ type: String, isArray: true })
  staff: string[];

  @ApiProperty({
    type: String,
    nullable: true,
    example: '45.00',
    description: 'Services of the booking. Null without client:read',
  })
  total: string | null;

  @ApiProperty({ type: String, example: 'BYN' })
  currency: string;

  @ApiProperty({
    type: Boolean,
    description:
      'The caller may open the booking: booking:read in its location, or booking.own:read as one of its staff',
  })
  canOpen: boolean;

  static fromStats(stats: ClientNextBookingStats): ClientNextBookingDto {
    return Object.assign(new ClientNextBookingDto(), {
      ...stats,
      startAt: stats.startAt.toISOString(),
      total: stats.total ? MoneyUtils.format(stats.total) : null,
    });
  }
}
