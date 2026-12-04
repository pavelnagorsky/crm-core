import { ApiProperty } from '@nestjs/swagger';
import {
  ProductUnit,
  SmsMessageKind,
  SmsProviderKind,
  StaffNotification,
  StaffNotificationEvent,
} from '@prisma/client';
import { SmsServiceError } from '../../../shared/sms/enums/sms-service-error.enum.js';
import { StaffNotificationPayload } from '../interfaces/staff-notification-payload.interface.js';

/** A row of the bell feed; the front builds the text from the event and the fields. */
export class StaffNotificationDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({
    enum: StaffNotificationEvent,
    enumName: 'StaffNotificationEvent',
  })
  event: StaffNotificationEvent;

  @ApiProperty({
    type: Boolean,
    description:
      'The client did it: «Отменена клиентом», «Перенесена клиентом»',
  })
  byClient: boolean;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'Where a click leads; for a review, the booking of the review. Null for SMS_SERVICE_FAILED and LOW_STOCK',
  })
  bookingId: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Анна К.',
    description: 'First name and the initial of the last name',
  })
  clientName: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'Стрижка, укладка' })
  serviceTitle: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Masters of the booking, comma-separated',
  })
  staffName: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Start of the booking after the event',
  })
  startAt: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  endAt: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'BOOKING_CHANGED that moved the start, client reschedule',
  })
  previousStartAt: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    minimum: 1,
    maximum: 5,
    description: 'REVIEW_CREATED',
  })
  rating: number | null;

  @ApiProperty({
    enum: SmsMessageKind,
    enumName: 'SmsMessageKind',
    nullable: true,
    description: 'SMS_FAILED',
  })
  smsKind: SmsMessageKind | null;

  @ApiProperty({
    enum: SmsProviderKind,
    enumName: 'SmsProviderKind',
    nullable: true,
    description: 'SMS_SERVICE_FAILED: the service of the location',
  })
  smsProvider: SmsProviderKind | null;

  @ApiProperty({
    enum: SmsServiceError,
    enumName: 'SmsServiceError',
    nullable: true,
    description: 'SMS_SERVICE_FAILED: why the service refuses every message',
  })
  smsError: SmsServiceError | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'LOW_STOCK: the first product by name',
  })
  productName: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    minimum: 1,
    description:
      'LOW_STOCK: how many products fell to or below their minimum in one operation',
  })
  productCount: number | null;

  @ApiProperty({
    enum: ProductUnit,
    enumName: 'ProductUnit',
    nullable: true,
    description: 'LOW_STOCK: unit of the first product',
  })
  productUnit: ProductUnit | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2.000',
    description: 'LOW_STOCK: stock of the first product after the operation',
  })
  quantityOnHand: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '5.000',
    description: 'LOW_STOCK: minimum of the first product',
  })
  reorderLevel: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  deliveredAt: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  readAt: string | null;

  static fromEntity(row: StaffNotification): StaffNotificationDto {
    const payload = row.payload as unknown as StaffNotificationPayload;
    const product = payload.products?.[0];
    return {
      id: row.id,
      event: row.event!,
      byClient: row.byClient,
      bookingId: row.bookingId,
      clientName: payload.clientName ?? null,
      serviceTitle: payload.serviceTitle ?? null,
      staffName: payload.staffName ?? null,
      startAt: payload.startAt ?? null,
      endAt: payload.endAt ?? null,
      previousStartAt: payload.previousStartAt ?? null,
      rating: payload.rating ?? null,
      smsKind: payload.smsKind ?? null,
      smsProvider: payload.smsProvider ?? null,
      smsError: payload.smsError ?? null,
      productName: product?.name ?? null,
      productCount: payload.products?.length || null,
      productUnit: product?.unit ?? null,
      quantityOnHand: product?.quantityOnHand ?? null,
      reorderLevel: product?.reorderLevel ?? null,
      deliveredAt: row.deliveredAt!.toISOString(),
      readAt: row.readAt?.toISOString() ?? null,
    };
  }
}
