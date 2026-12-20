import { ApiProperty } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { PendingNotice } from '../../client-notifications/interfaces/pending-notice.interface.js';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { BookingChannel } from '../enums/booking-channel.enum.js';
import { BookingStatus } from '../enums/booking-status.enum.js';
import { TrafficSource } from '../../booking-traffic/enums/traffic-source.enum.js';
import { formatCertificateCode } from '../../loyalty/rules/certificate-code.rules.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import { BookingClientNoticeDto } from './booking-client-notice.dto.js';
import { BookingItemResponseDto } from './booking-item-response.dto.js';

export class BookingResponseDto {
  @ApiProperty({ type: String })
  id: string;

  @ApiProperty({ type: Number, description: 'Number in the brand.' })
  number: number;

  @ApiProperty({ type: String })
  locationId: string;

  @ApiProperty({ type: String, nullable: true })
  clientId: string | null;

  @ApiProperty({ type: Date })
  startAt: Date;

  @ApiProperty({ type: Date })
  endAt: Date;

  @ApiProperty({
    type: Number,
    description:
      'How many people come (docs/booking-party-api.md): a line per person and service',
  })
  partySize: number;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'The group session of a participant (docs/group-sessions-api.md); null for a visit of its own',
  })
  groupSessionId: string | null;

  @ApiProperty({ type: String, nullable: true })
  bundleId: string | null;

  @ApiProperty({ enum: BookingStatus })
  status: BookingStatus;

  @ApiProperty({
    enum: BookingChannel,
    enumName: 'BookingChannel',
    description:
      'Where the booking was made: public booking page, site widget or staff journal',
  })
  channel: BookingChannel;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Booking page of a PUBLIC_PAGE booking; null once deleted',
  })
  bookingPageId: string | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Widget of a WIDGET booking; null once deleted',
  })
  bookingWidgetId: string | null;

  @ApiProperty({
    enum: TrafficSource,
    enumName: 'TrafficSource',
    nullable: true,
    description:
      'Marketing source. Always set on online bookings (DIRECT when nothing is known) and read-only there; on a manual booking null means not specified',
  })
  trafficSource: TrafficSource | null;

  @ApiProperty({
    type: String,
    maxLength: 64,
    nullable: true,
    description:
      'Source detail ("Уточнение"): campaign, platform, site or engine, lowercase',
  })
  trafficSourceDetail: string | null;

  @ApiProperty({
    type: Boolean,
    description: 'Whether this manual booking uses custom time.',
  })
  isCustomTime: boolean;

  @ApiProperty({ type: String })
  clientFirstName: string;

  @ApiProperty({ type: String })
  clientLastName: string;

  @ApiProperty({ type: String, nullable: true })
  clientPhone: string | null;

  @ApiProperty({ type: String, nullable: true })
  clientEmail: string | null;

  @ApiProperty({
    type: Boolean,
    description: "Whether this is the client's first booking in the brand.",
  })
  isNewClient: boolean;

  @ApiProperty({ type: () => BookingItemResponseDto, isArray: true })
  items: BookingItemResponseDto[];

  @ApiPrice()
  totalListPrice: string;

  @ApiPrice()
  totalChargedPrice: string;

  @ApiProperty({ type: Number })
  totalDuration: number;

  @ApiProperty({ type: String, nullable: true })
  notes: string | null;

  @ApiProperty({ type: String, nullable: true })
  internalNotes: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Promo code the visit was priced with, upper case',
  })
  promoCode: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'K7M-4QX2',
    description:
      'Gift certificate code the client named when booking, with a hyphen. Not a payment: the certificate is spent when the visit is paid',
  })
  certificateCode: string | null;

  @ApiProperty({
    type: Boolean,
    description:
      'An online request sent without the SMS code: the phone of the client is not confirmed',
  })
  phoneUnverified: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'Staff tell the client about this booking by email and SMS: the confirmation and later moves. Set at creation',
  })
  notifyClient: boolean;

  @ApiProperty({
    type: () => BookingClientNoticeDto,
    nullable: true,
    description:
      'A notice to the client (email and SMS) still waiting to go out',
  })
  clientNotice: BookingClientNoticeDto | null;

  @ApiProperty({ type: Date })
  createdAt: Date;

  @ApiProperty({ type: Date })
  updatedAt: Date;

  @ApiProperty({
    type: Number,
    description:
      'Version of the booking; staff changes send it back as expectedVersion',
  })
  version: number;

  static fromEntity(
    booking: BookingWithItems,
    clientNotice: PendingNotice | null,
  ): BookingResponseDto {
    const dto = new BookingResponseDto();
    dto.id = booking.id;
    dto.number = booking.number;
    dto.locationId = booking.locationId;
    dto.clientId = booking.clientId;
    dto.startAt = booking.startAt;
    dto.endAt = booking.endAt;
    dto.partySize = booking.partySize;
    dto.groupSessionId = booking.groupSessionId;
    dto.bundleId = booking.bundleId;
    dto.status = booking.status as BookingStatus;
    dto.channel = booking.channel as BookingChannel;
    dto.bookingPageId = booking.bookingPageId;
    dto.bookingWidgetId = booking.bookingWidgetId;
    dto.trafficSource = booking.trafficSource as TrafficSource | null;
    dto.trafficSourceDetail = booking.trafficSourceDetail;
    dto.isCustomTime = booking.isCustomTime;
    dto.notifyClient = booking.notifyClient;
    dto.clientNotice = BookingClientNoticeDto.fromNotice(clientNotice);
    dto.clientFirstName = booking.clientFirstName;
    dto.clientLastName = booking.clientLastName;
    dto.clientPhone = booking.clientPhone;
    dto.clientEmail = booking.clientEmail;
    dto.isNewClient = Boolean(booking.acquiredClient);
    dto.items = booking.items.map((item) =>
      BookingItemResponseDto.fromEntity(item),
    );
    dto.totalListPrice = MoneyUtils.format(
      booking.items.reduce(
        (sum, item) => sum.plus(item.listPrice),
        new Prisma.Decimal(0),
      ),
    );
    dto.totalChargedPrice = MoneyUtils.format(
      booking.items.reduce(
        (sum, item) => sum.plus(item.customPrice ?? item.chargedPrice),
        new Prisma.Decimal(0),
      ),
    );
    dto.totalDuration = Math.round(
      (booking.endAt.getTime() - booking.startAt.getTime()) / 60_000,
    );
    dto.notes = booking.notes;
    dto.internalNotes = booking.internalNotes;
    dto.promoCode = booking.promoCode;
    dto.certificateCode = booking.certificateCode
      ? formatCertificateCode(booking.certificateCode)
      : null;
    dto.phoneUnverified = booking.phoneUnverified;
    dto.createdAt = booking.createdAt;
    dto.updatedAt = booking.updatedAt;
    dto.version = booking.version;
    return dto;
  }
}
