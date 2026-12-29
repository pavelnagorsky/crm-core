import { ApiExtraModels, ApiProperty, getSchemaPath } from '@nestjs/swagger';
import { StaffNotification, StaffNotificationKind } from '@prisma/client';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import type { StaffNotificationData } from '../interfaces/staff-notification-data.type.js';
import type { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import type { StaffNotificationLink } from '../interfaces/staff-notification-link.type.js';
import { StaffNotificationAiDataDto } from './staff-notification-ai-data.dto.js';
import { StaffNotificationBillingLinkDto } from './staff-notification-billing-link.dto.js';
import { StaffNotificationBookingDataDto } from './staff-notification-booking-data.dto.js';
import { StaffNotificationBookingLinkDto } from './staff-notification-booking-link.dto.js';
import { StaffNotificationCalendarDayLinkDto } from './staff-notification-calendar-day-link.dto.js';
import { StaffNotificationAbonementsDataDto } from './staff-notification-abonements-data.dto.js';
import { StaffNotificationAbonementsLinkDto } from './staff-notification-abonements-link.dto.js';
import { StaffNotificationCertificatesDataDto } from './staff-notification-certificates-data.dto.js';
import { StaffNotificationCertificatesLinkDto } from './staff-notification-certificates-link.dto.js';
import { StaffNotificationClientBotDataDto } from './staff-notification-client-bot-data.dto.js';
import { StaffNotificationClientBotLinkDto } from './staff-notification-client-bot-link.dto.js';
import { StaffNotificationClientDialogLinkDto } from './staff-notification-client-dialog-link.dto.js';
import { StaffNotificationClientWaitingDataDto } from './staff-notification-client-waiting-data.dto.js';
import { StaffNotificationInventoryDocumentLinkDto } from './staff-notification-inventory-document-link.dto.js';
import { StaffNotificationInventoryLinkDto } from './staff-notification-inventory-link.dto.js';
import { StaffNotificationInvitationDataDto } from './staff-notification-invitation-data.dto.js';
import { StaffNotificationLowStockDataDto } from './staff-notification-low-stock-data.dto.js';
import { StaffNotificationReviewDataDto } from './staff-notification-review-data.dto.js';
import { StaffNotificationReviewsLinkDto } from './staff-notification-reviews-link.dto.js';
import { StaffNotificationScheduleEndingDataDto } from './staff-notification-schedule-ending-data.dto.js';
import { StaffNotificationSmsBalanceDataDto } from './staff-notification-sms-balance-data.dto.js';
import { StaffNotificationSmsConnectionLinkDto } from './staff-notification-sms-connection-link.dto.js';
import { StaffNotificationSmsFailedDataDto } from './staff-notification-sms-failed-data.dto.js';
import { StaffNotificationSmsServiceDataDto } from './staff-notification-sms-service-data.dto.js';
import { StaffNotificationStaffScheduleLinkDto } from './staff-notification-staff-schedule-link.dto.js';
import { StaffNotificationSubscriptionDataDto } from './staff-notification-subscription-data.dto.js';
import { StaffNotificationTeamMemberLinkDto } from './staff-notification-team-member-link.dto.js';
import { StaffNotificationTextDto } from './staff-notification-text.dto.js';
import { StaffNotificationTimeClosedDataDto } from './staff-notification-time-closed-data.dto.js';
import { StaffNotificationTransferDataDto } from './staff-notification-transfer-data.dto.js';
import { StaffNotificationRequestsUnansweredDataDto } from './staff-notification-requests-unanswered-data.dto.js';

const BOOKING_DATA = getSchemaPath(StaffNotificationBookingDataDto);

/** A row of the bell feed: `text` has the ready words, `data` what they were made from. */
@ApiExtraModels(
  StaffNotificationBookingDataDto,
  StaffNotificationReviewDataDto,
  StaffNotificationSmsFailedDataDto,
  StaffNotificationSmsServiceDataDto,
  StaffNotificationLowStockDataDto,
  StaffNotificationSubscriptionDataDto,
  StaffNotificationAiDataDto,
  StaffNotificationRequestsUnansweredDataDto,
  StaffNotificationScheduleEndingDataDto,
  StaffNotificationSmsBalanceDataDto,
  StaffNotificationTransferDataDto,
  StaffNotificationInvitationDataDto,
  StaffNotificationCertificatesDataDto,
  StaffNotificationAbonementsDataDto,
  StaffNotificationBookingLinkDto,
  StaffNotificationReviewsLinkDto,
  StaffNotificationInventoryLinkDto,
  StaffNotificationSmsConnectionLinkDto,
  StaffNotificationBillingLinkDto,
  StaffNotificationCalendarDayLinkDto,
  StaffNotificationStaffScheduleLinkDto,
  StaffNotificationInventoryDocumentLinkDto,
  StaffNotificationTeamMemberLinkDto,
  StaffNotificationCertificatesLinkDto,
  StaffNotificationAbonementsLinkDto,
  StaffNotificationClientWaitingDataDto,
  StaffNotificationClientBotDataDto,
  StaffNotificationClientDialogLinkDto,
  StaffNotificationClientBotLinkDto,
  StaffNotificationTimeClosedDataDto,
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
    description: 'The client did it: cancelled or moved by the client',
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
      { $ref: getSchemaPath(StaffNotificationBillingLinkDto) },
      { $ref: getSchemaPath(StaffNotificationCalendarDayLinkDto) },
      { $ref: getSchemaPath(StaffNotificationStaffScheduleLinkDto) },
      { $ref: getSchemaPath(StaffNotificationInventoryDocumentLinkDto) },
      { $ref: getSchemaPath(StaffNotificationTeamMemberLinkDto) },
      { $ref: getSchemaPath(StaffNotificationCertificatesLinkDto) },
      { $ref: getSchemaPath(StaffNotificationAbonementsLinkDto) },
      { $ref: getSchemaPath(StaffNotificationClientDialogLinkDto) },
      { $ref: getSchemaPath(StaffNotificationClientBotLinkDto) },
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
        [StaffNotificationLinkType.BILLING]: getSchemaPath(
          StaffNotificationBillingLinkDto,
        ),
        [StaffNotificationLinkType.CALENDAR_DAY]: getSchemaPath(
          StaffNotificationCalendarDayLinkDto,
        ),
        [StaffNotificationLinkType.STAFF_SCHEDULE]: getSchemaPath(
          StaffNotificationStaffScheduleLinkDto,
        ),
        [StaffNotificationLinkType.INVENTORY_DOCUMENT]: getSchemaPath(
          StaffNotificationInventoryDocumentLinkDto,
        ),
        [StaffNotificationLinkType.TEAM_MEMBER]: getSchemaPath(
          StaffNotificationTeamMemberLinkDto,
        ),
        [StaffNotificationLinkType.CERTIFICATES_EXPIRING]: getSchemaPath(
          StaffNotificationCertificatesLinkDto,
        ),
        [StaffNotificationLinkType.CLIENT_DIALOG]: getSchemaPath(
          StaffNotificationClientDialogLinkDto,
        ),
        [StaffNotificationLinkType.CLIENT_BOT]: getSchemaPath(
          StaffNotificationClientBotLinkDto,
        ),
        [StaffNotificationLinkType.ABONEMENTS_EXPIRING]: getSchemaPath(
          StaffNotificationAbonementsLinkDto,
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
      { $ref: getSchemaPath(StaffNotificationSubscriptionDataDto) },
      { $ref: getSchemaPath(StaffNotificationAiDataDto) },
      { $ref: getSchemaPath(StaffNotificationRequestsUnansweredDataDto) },
      { $ref: getSchemaPath(StaffNotificationScheduleEndingDataDto) },
      { $ref: getSchemaPath(StaffNotificationSmsBalanceDataDto) },
      { $ref: getSchemaPath(StaffNotificationTransferDataDto) },
      { $ref: getSchemaPath(StaffNotificationInvitationDataDto) },
      { $ref: getSchemaPath(StaffNotificationCertificatesDataDto) },
      { $ref: getSchemaPath(StaffNotificationAbonementsDataDto) },
      { $ref: getSchemaPath(StaffNotificationClientWaitingDataDto) },
      { $ref: getSchemaPath(StaffNotificationClientBotDataDto) },
      { $ref: getSchemaPath(StaffNotificationTimeClosedDataDto) },
    ],
    discriminator: {
      propertyName: 'kind',
      mapping: {
        [StaffNotificationKind.BOOKING_CREATED]: BOOKING_DATA,
        [StaffNotificationKind.BOOKING_REQUESTED]: BOOKING_DATA,
        [StaffNotificationKind.BOOKING_CHANGED]: BOOKING_DATA,
        [StaffNotificationKind.BOOKING_CANCELLED]: BOOKING_DATA,
        [StaffNotificationKind.BOOKING_UNASSIGNED]: BOOKING_DATA,
        [StaffNotificationKind.MEMBER_ABONEMENT_ENDED]: BOOKING_DATA,
        [StaffNotificationKind.WAITLIST_ENROLLED]: BOOKING_DATA,
        [StaffNotificationKind.CLIENT_LATE]: BOOKING_DATA,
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
        [StaffNotificationKind.SUBSCRIPTION_NOTICE]: getSchemaPath(
          StaffNotificationSubscriptionDataDto,
        ),
        [StaffNotificationKind.AI_NOTICE]: getSchemaPath(
          StaffNotificationAiDataDto,
        ),
        [StaffNotificationKind.REQUESTS_UNANSWERED]: getSchemaPath(
          StaffNotificationRequestsUnansweredDataDto,
        ),
        [StaffNotificationKind.SCHEDULE_ENDING]: getSchemaPath(
          StaffNotificationScheduleEndingDataDto,
        ),
        [StaffNotificationKind.SMS_BALANCE_LOW]: getSchemaPath(
          StaffNotificationSmsBalanceDataDto,
        ),
        [StaffNotificationKind.TRANSFER_RECEIVED]: getSchemaPath(
          StaffNotificationTransferDataDto,
        ),
        [StaffNotificationKind.TRANSFER_CANCELLED]: getSchemaPath(
          StaffNotificationTransferDataDto,
        ),
        [StaffNotificationKind.INVITATION_ACCEPTED]: getSchemaPath(
          StaffNotificationInvitationDataDto,
        ),
        [StaffNotificationKind.CERTIFICATES_EXPIRING]: getSchemaPath(
          StaffNotificationCertificatesDataDto,
        ),
        [StaffNotificationKind.CLIENT_WAITING]: getSchemaPath(
          StaffNotificationClientWaitingDataDto,
        ),
        [StaffNotificationKind.CLIENT_BOT_NOTICE]: getSchemaPath(
          StaffNotificationClientBotDataDto,
        ),
        [StaffNotificationKind.ABONEMENTS_EXPIRING]: getSchemaPath(
          StaffNotificationAbonementsDataDto,
        ),
        [StaffNotificationKind.TIME_CLOSED]: getSchemaPath(
          StaffNotificationTimeClosedDataDto,
        ),
      },
    },
  })
  data: StaffNotificationData;

  @ApiProperty({ type: () => StaffNotificationTextDto })
  text: StaffNotificationTextDto;

  @ApiProperty({ type: String, format: 'date-time' })
  deliveredAt: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  readAt: string | null;

  /** Rows of the feed are delivered: they have a kind and data. */
  static fromEntity(
    row: StaffNotification,
    text: TelegramCardText,
  ): StaffNotificationDto {
    return {
      id: row.id,
      kind: row.kind!,
      byClient: row.byClient,
      locationId: row.locationId,
      link: row.link as unknown as StaffNotificationLink,
      data: row.payload as unknown as StaffNotificationData,
      text,
      deliveredAt: row.deliveredAt!.toISOString(),
      readAt: row.readAt?.toISOString() ?? null,
    };
  }
}
