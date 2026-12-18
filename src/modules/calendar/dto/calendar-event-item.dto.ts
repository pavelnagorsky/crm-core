import { ApiProperty } from '@nestjs/swagger';
import { BookingStatus, CalendarEventRepeatType } from '@prisma/client';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { CalendarItemType } from '../enums/calendar-item-type.enum.js';
import { PaymentStatus } from '../../payments/enums/payment-status.enum.js';
import { CalendarBookingView } from '../interfaces/calendar-booking-view.interface.js';

export class CalendarEventItemDto {
  @ApiProperty({
    type: String,
    description:
      'Card key in this response. A block occurrence is {eventId}:{date}.',
  })
  id: string;

  @ApiProperty({ enum: CalendarItemType })
  type: CalendarItemType;

  @ApiProperty({
    enum: BookingStatus,
    nullable: true,
    description:
      'Booking status. Included for every calendar reader regardless of role. Null for blocks and integration events.',
  })
  status: BookingStatus | null;

  @ApiProperty({
    enum: PaymentStatus,
    enumName: 'PaymentStatus',
    nullable: true,
    description:
      'Payment status of the visit, the same on every card of a booking. Null for blocks and integration events. NOT_SPECIFIED is worth a mark only on past or completed visits. NOT_TRACKED: the visit is out of payment tracking (tracking disabled or the visit started before Location.paymentTrackingSince), show nothing.',
  })
  paymentStatus: PaymentStatus | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Id for GET by id. Null when that endpoint does not exist.',
  })
  entityId: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Version of the booking; staff changes send it back as expectedVersion. Null for blocks and integration events.',
  })
  version: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Brand booking number. Null for blocks and integration events.',
  })
  number: number | null;

  @ApiProperty({ type: String, nullable: true })
  staffId: string | null;

  @ApiProperty({ type: String, nullable: true })
  staffName: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Booking client first and last name. Included for every calendar reader regardless of role. Null for blocks and integration events.',
  })
  clientName: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Booking client phone. Every booking in the calendar is one the caller may read (booking:read, or booking.own:read for own bookings). Null for blocks, integration events and bookings without a phone.',
  })
  clientPhone: string | null;

  @ApiProperty({
    type: Boolean,
    description:
      "Whether this booking is the client's first booking in the brand. False for blocks and integration events.",
  })
  isNewClient: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'The client left a comment with the booking. False for blocks and integration events.',
  })
  hasClientComment: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'Booked online (booking page or widget), not in the cabinet. False for blocks and integration events.',
  })
  isOnline: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'The latest SMS of the booking failed, was not delivered or its fate is unknown. False for blocks and integration events.',
  })
  smsProblem: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Explicit event name. Null when the card should fall back to the type label.',
  })
  title: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Booking service line: one title, two titles joined by " + ", or a count from three upward.',
  })
  subtitle: string | null;

  @ApiPrice({
    nullable: true,
    description:
      'Booking amount as a decimal string. Null when the event has no price.',
  })
  price: string | null;

  @ApiProperty({
    type: String,
    description: 'YYYY-MM-DD in the business timezone',
  })
  date: string;

  @ApiProperty({ type: String, description: 'HH:mm in the business timezone' })
  startTime: string;

  @ApiProperty({ type: String, description: 'HH:mm in the business timezone' })
  endTime: string;

  @ApiProperty({
    type: Boolean,
    description:
      'A service of the booking card goes by an abonement (docs/loyalty-stage3-api.md, section 5). False for blocks and integration events.',
  })
  hasAbonement: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'The booking line that ends the card when it is hourly (docs/resources-rental-api.md, section 4): dragging the card end changes its durationMinutes. Null for other cards, blocks and integration events.',
  })
  hourlyItemId: string | null;

  @ApiProperty({
    type: Number,
    description:
      'People of the booking (docs/booking-party-api.md): «Макарова Е. · 2 чел.» in every master column. 1 for blocks and integration events.',
  })
  partySize: number;

  @ApiProperty({ type: Boolean })
  editable: boolean;

  @ApiProperty({ type: Boolean })
  repeating: boolean;

  static block(
    event: {
      id: string;
      staffId: string | null;
      title: string | null;
      reason: string | null;
      repeatType: CalendarEventRepeatType;
    },
    date: string,
    startTime: string,
    endTime: string,
    staffName: string | null,
  ): CalendarEventItemDto {
    const dto = CalendarEventItemDto.placed(
      event,
      CalendarItemType.BLOCK,
      date,
      startTime,
      endTime,
      staffName,
    );
    dto.title = event.title?.trim() || event.reason?.trim() || null;
    return dto;
  }

  static integration(
    event: {
      id: string;
      staffId: string | null;
      title: string | null;
      repeatType: CalendarEventRepeatType;
    },
    date: string,
    startTime: string,
    endTime: string,
    staffName: string | null,
  ): CalendarEventItemDto {
    const dto = CalendarEventItemDto.placed(
      event,
      CalendarItemType.INTEGRATION,
      date,
      startTime,
      endTime,
      staffName,
    );
    dto.title = event.title?.trim() || null;
    return dto;
  }

  static booking(
    booking: CalendarBookingView,
    timezone: string,
  ): CalendarEventItemDto {
    const start = TimeUtils.toZonedParts(booking.startAt, timezone);
    const end = TimeUtils.toZonedParts(booking.endAt, timezone);
    const dto = new CalendarEventItemDto();
    dto.id = booking.id;
    dto.type = CalendarItemType.BOOKING;
    dto.status = booking.status;
    dto.paymentStatus = booking.paymentStatus;
    dto.entityId = booking.entityId;
    dto.version = booking.version;
    dto.number = booking.number;
    dto.staffId = booking.staffId;
    dto.staffName = booking.staffName;
    dto.clientName = booking.clientName;
    dto.clientPhone = booking.clientPhone;
    dto.isNewClient = booking.isNewClient;
    dto.hasClientComment = booking.hasClientComment;
    dto.isOnline = booking.isOnline;
    dto.smsProblem = booking.smsProblem;
    dto.title = null;
    dto.subtitle = serviceSubtitle(booking.serviceLines);
    dto.price = booking.price;
    dto.hasAbonement = booking.hasAbonement;
    dto.hourlyItemId = booking.hourlyItemId;
    dto.partySize = booking.partySize;
    dto.date = TimeUtils.zonedDateStr(booking.startAt, timezone);
    dto.startTime = TimeUtils.minutesToHHmm(start.hour * 60 + start.minute);
    dto.endTime = TimeUtils.minutesToHHmm(end.hour * 60 + end.minute);
    dto.editable = false;
    dto.repeating = false;
    return dto;
  }

  private static placed(
    event: {
      id: string;
      staffId: string | null;
      repeatType: CalendarEventRepeatType;
    },
    type: CalendarItemType,
    date: string,
    startTime: string,
    endTime: string,
    staffName: string | null,
  ): CalendarEventItemDto {
    const dto = new CalendarEventItemDto();
    dto.id = `${event.id}:${date}`;
    dto.type = type;
    dto.status = null;
    dto.paymentStatus = null;
    dto.entityId = event.id;
    dto.version = null;
    dto.number = null;
    dto.staffId = event.staffId;
    dto.staffName = event.staffId ? staffName : null;
    dto.clientName = null;
    dto.clientPhone = null;
    dto.isNewClient = false;
    dto.hasClientComment = false;
    dto.isOnline = false;
    dto.smsProblem = false;
    dto.title = null;
    dto.subtitle = null;
    dto.price = null;
    dto.hasAbonement = false;
    dto.hourlyItemId = null;
    dto.partySize = 1;
    dto.date = date;
    dto.startTime = startTime;
    dto.endTime = endTime;
    dto.editable = true;
    dto.repeating = event.repeatType === CalendarEventRepeatType.WEEKLY;
    return dto;
  }
}

function serviceSubtitle(titles: string[]): string | null {
  const names = titles.map((title) => title.trim()).filter((title) => title);
  if (names.length === 0) return null;
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} + ${names[1]}`;
  return `${names.length} ${serviceCountWord(names.length)}`;
}

function serviceCountWord(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'услуга';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'услуги';
  return 'услуг';
}
