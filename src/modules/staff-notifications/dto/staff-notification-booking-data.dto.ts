import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationKind } from '@prisma/client';
import type { StaffNotificationBookingKind } from '../interfaces/staff-notification-booking-kind.type.js';

/** BOOKING_CREATED, BOOKING_REQUESTED, BOOKING_CHANGED, BOOKING_CANCELLED, BOOKING_UNASSIGNED, MEMBER_ABONEMENT_ENDED, WAITLIST_ENROLLED, CLIENT_LATE. */
export class StaffNotificationBookingDataDto {
  @ApiProperty({
    enum: [
      StaffNotificationKind.BOOKING_CREATED,
      StaffNotificationKind.BOOKING_REQUESTED,
      StaffNotificationKind.BOOKING_CHANGED,
      StaffNotificationKind.BOOKING_CANCELLED,
      StaffNotificationKind.BOOKING_UNASSIGNED,
      StaffNotificationKind.MEMBER_ABONEMENT_ENDED,
      StaffNotificationKind.WAITLIST_ENROLLED,
      StaffNotificationKind.CLIENT_LATE,
    ],
  })
  kind: StaffNotificationBookingKind;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Anna K.',
    description: 'First name and the initial of the last name',
  })
  clientName: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'Haircut, styling' })
  serviceTitle: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'People of the booking, comma-separated',
  })
  staffName: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Pool 3',
    description: 'Resources of the booking (tables, rooms), comma-separated',
  })
  resourceName: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'Start of the booking after the event',
  })
  startAt: string;

  @ApiProperty({ type: String, format: 'date-time' })
  endAt: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'BOOKING_CHANGED that moved the start',
  })
  previousStartAt: string | null;

  @ApiProperty({
    type: Boolean,
    required: false,
    description:
      'BOOKING_CHANGED by a client: the location confirms online bookings by hand, so the new time waits for staff',
  })
  awaitsConfirmation?: boolean;

  @ApiProperty({
    type: Boolean,
    required: false,
    description: 'The client made the booking in the Telegram bot',
  })
  viaBot?: boolean;

  @ApiProperty({
    type: 'integer',
    required: false,
    example: 20,
    description: 'CLIENT_LATE: how late the client is, in minutes',
  })
  lateMinutes?: number;
}
