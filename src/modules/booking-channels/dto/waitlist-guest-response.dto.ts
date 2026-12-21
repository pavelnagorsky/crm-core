import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ApiProperty } from '@nestjs/swagger';
import { WaitlistGuestStatus } from '../../bookings/enums/waitlist-guest-status.enum.js';
import { WaitlistGuestView } from '../../bookings/interfaces/waitlist-guest-view.interface.js';
import { ClientBookingChannel } from '../interfaces/client-booking-channel.interface.js';
import { BookingFormThemeDto } from './booking-form-theme.dto.js';

/** The waitlist page of a guest (G5). */
export class WaitlistGuestResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;

  @ApiProperty({
    enum: WaitlistGuestStatus,
    enumName: 'WaitlistGuestStatus',
    description:
      'WAITING in line; ENROLLED booked from it (see bookingManageUrl); LEFT; REMOVED by the salon or not bookable; CANCELLED session; PAST: the session started or the line closed without a seat',
  })
  status: WaitlistGuestStatus;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Place in line while WAITING',
  })
  position: number | null;

  @ApiProperty({ type: Number, description: 'People booked only together' })
  seats: number;

  @ApiProperty({ type: String })
  firstName: string;

  @ApiProperty({ type: Date })
  startAt: Date;

  @ApiProperty({ type: Date })
  endAt: Date;

  @ApiProperty({ type: String, description: 'IANA zone of the location' })
  timezone: string;

  @ApiProperty({ type: String })
  serviceTitle: string;

  @ApiProperty({ type: String })
  staffName: string;

  @ApiProperty({
    type: String,
    description: 'What the seats cost now, decimal string',
  })
  price: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Price before the promotion; null without one',
  })
  listPrice: string | null;

  @ApiProperty({
    type: Date,
    nullable: true,
    description:
      'Until this moment the guest is booked by itself when a seat frees up; null when the line no longer books',
  })
  waitlistUntil: Date | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'The page of the booking made from the line, moved or cancelled later too: the page sends an ENROLLED guest there',
  })
  bookingManageUrl: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'The "choose another session" button leads there; as in a booking',
  })
  bookingPagePath: string | null;

  @ApiProperty({ type: () => BookingFormThemeDto })
  theme: BookingFormThemeDto;

  @ApiProperty({ type: Boolean, description: 'false hides the trainer' })
  showStaff: boolean;

  static from(
    view: WaitlistGuestView,
    channel: ClientBookingChannel,
    bookingManageUrl: string | null,
  ): WaitlistGuestResponseDto {
    return {
      id: view.entry.id,
      locationId: view.entry.locationId,
      status: view.status,
      position: view.position,
      seats: view.entry.seats,
      firstName: view.entry.firstName,
      startAt: view.startAt,
      endAt: view.endAt,
      timezone: view.timezone,
      serviceTitle: view.serviceTitle,
      staffName: view.staffName,
      price: MoneyUtils.format(view.price.price),
      listPrice: view.price.listPrice
        ? MoneyUtils.format(view.price.listPrice)
        : null,
      waitlistUntil: view.waitlistUntil,
      bookingManageUrl,
      bookingPagePath: channel.bookingPagePath,
      theme: channel.theme,
      showStaff: channel.showStaff,
    };
  }
}
