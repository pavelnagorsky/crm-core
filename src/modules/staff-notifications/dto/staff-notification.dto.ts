import { ApiExtraModels, ApiProperty, getSchemaPath } from '@nestjs/swagger';
import { StaffNotification, StaffNotificationKind } from '@prisma/client';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import type { StaffNotificationData } from '../interfaces/staff-notification-data.type.js';
import type { StaffNotificationLink } from '../interfaces/staff-notification-link.type.js';
import { StaffNotificationBookingDataDto } from './staff-notification-booking-data.dto.js';
import { StaffNotificationBookingLinkDto } from './staff-notification-booking-link.dto.js';
import { StaffNotificationInventoryLinkDto } from './staff-notification-inventory-link.dto.js';
import { StaffNotificationLowStockDataDto } from './staff-notification-low-stock-data.dto.js';
import { StaffNotificationReviewDataDto } from './staff-notification-review-data.dto.js';
import { StaffNotificationReviewsLinkDto } from './staff-notification-reviews-link.dto.js';
import { StaffNotificationSmsConnectionLinkDto } from './staff-notification-sms-connection-link.dto.js';
import { StaffNotificationSmsFailedDataDto } from './staff-notification-sms-failed-data.dto.js';
import { StaffNotificationSmsServiceDataDto } from './staff-notification-sms-service-data.dto.js';

const BOOKING_DATA = getSchemaPath(StaffNotificationBookingDataDto);

/** A row of the bell feed; the front builds the text from `kind`, `byClient` and `data`. */
@ApiExtraModels(
  StaffNotificationBookingDataDto,
  StaffNotificationReviewDataDto,
  StaffNotificationSmsFailedDataDto,
  StaffNotificationSmsServiceDataDto,
  StaffNotificationLowStockDataDto,
  StaffNotificationBookingLinkDto,
  StaffNotificationReviewsLinkDto,
  StaffNotificationInventoryLinkDto,
  StaffNotificationSmsConnectionLinkDto,
)
export class StaffNotificationDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({
    enum: StaffNotificationKind,
    enumName: 'StaffNotificationKind',
  })
  kind: StaffNotificationKind;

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
      'Null: a notification of the whole brand, shown in every location of it',
  })
  locationId: string | null;

  @ApiProperty({
    description: 'Where a click leads',
    oneOf: [
      { $ref: getSchemaPath(StaffNotificationBookingLinkDto) },
      { $ref: getSchemaPath(StaffNotificationReviewsLinkDto) },
      { $ref: getSchemaPath(StaffNotificationInventoryLinkDto) },
      { $ref: getSchemaPath(StaffNotificationSmsConnectionLinkDto) },
    ],
    discriminator: {
      propertyName: 'type',
      mapping: {
        [StaffNotificationLinkType.BOOKING]: getSchemaPath(
          StaffNotificationBookingLinkDto,
        ),
        [StaffNotificationLinkType.REVIEWS]: getSchemaPath(
          StaffNotificationReviewsLinkDto,
        ),
        [StaffNotificationLinkType.INVENTORY_LOW_STOCK]: getSchemaPath(
          StaffNotificationInventoryLinkDto,
        ),
        [StaffNotificationLinkType.SMS_CONNECTION]: getSchemaPath(
          StaffNotificationSmsConnectionLinkDto,
        ),
      },
    },
  })
  link: StaffNotificationLink;

  @ApiProperty({
    description: 'The text data as of the event, by `kind`',
    oneOf: [
      { $ref: BOOKING_DATA },
      { $ref: getSchemaPath(StaffNotificationReviewDataDto) },
      { $ref: getSchemaPath(StaffNotificationSmsFailedDataDto) },
      { $ref: getSchemaPath(StaffNotificationSmsServiceDataDto) },
      { $ref: getSchemaPath(StaffNotificationLowStockDataDto) },
    ],
    discriminator: {
      propertyName: 'kind',
      mapping: {
        [StaffNotificationKind.BOOKING_CREATED]: BOOKING_DATA,
        [StaffNotificationKind.BOOKING_REQUESTED]: BOOKING_DATA,
        [StaffNotificationKind.BOOKING_CHANGED]: BOOKING_DATA,
        [StaffNotificationKind.BOOKING_CANCELLED]: BOOKING_DATA,
        [StaffNotificationKind.BOOKING_UNASSIGNED]: BOOKING_DATA,
        [StaffNotificationKind.BOOKING_CONFIRMED_BY_CLIENT]: BOOKING_DATA,
        [StaffNotificationKind.REVIEW_CREATED]: getSchemaPath(
          StaffNotificationReviewDataDto,
        ),
        [StaffNotificationKind.SMS_FAILED]: getSchemaPath(
          StaffNotificationSmsFailedDataDto,
        ),
        [StaffNotificationKind.SMS_SERVICE_FAILED]: getSchemaPath(
          StaffNotificationSmsServiceDataDto,
        ),
        [StaffNotificationKind.LOW_STOCK]: getSchemaPath(
          StaffNotificationLowStockDataDto,
        ),
      },
    },
  })
  data: StaffNotificationData;

  @ApiProperty({ type: String, format: 'date-time' })
  deliveredAt: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  readAt: string | null;

  /** Rows of the feed are delivered: they have a kind and data. */
  static fromEntity(row: StaffNotification): StaffNotificationDto {
    return {
      id: row.id,
      kind: row.kind!,
      byClient: row.byClient,
      locationId: row.locationId,
      link: row.link as unknown as StaffNotificationLink,
      data: row.payload as unknown as StaffNotificationData,
      deliveredAt: row.deliveredAt!.toISOString(),
      readAt: row.readAt?.toISOString() ?? null,
    };
  }
}
