import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { BookingStatus } from '../../bookings/enums/booking-status.enum.js';
import { GuestUpcomingItemDto } from './guest-upcoming-item.dto.js';

export class GuestUpcomingVisitDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;

  @ApiProperty({
    enum: BookingStatus,
    enumName: 'BookingStatus',
    description: 'PENDING or CONFIRMED',
  })
  status: BookingStatus;

  @ApiProperty({ type: Date })
  startAt: Date;

  @ApiProperty({
    type: Date,
    description: 'Without the preparation after the last service',
  })
  endAt: Date;

  @ApiProperty({ type: Number })
  partySize: number;

  @ApiProperty({ type: () => GuestUpcomingItemDto, isArray: true })
  items: GuestUpcomingItemDto[];

  @ApiPrice()
  total: string;

  @ApiProperty({
    type: Boolean,
    description: 'The client may move or cancel it online now',
  })
  canChange: boolean;

  @ApiProperty({
    type: Date,
    nullable: true,
    description:
      'Last moment to move or cancel online; null when the location turned it off or the visit has started',
  })
  changesUntil: Date | null;

  @ApiProperty({
    type: String,
    description: 'Opens the visit: /booking/manage#token=',
  })
  manageToken: string;
}
