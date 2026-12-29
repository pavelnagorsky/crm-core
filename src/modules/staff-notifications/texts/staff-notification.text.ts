import { StaffNotificationKind } from '@prisma/client';
import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import { StaffNotificationData } from '../interfaces/staff-notification-data.type.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import {
  bookingCancelledText,
  bookingChangedText,
  bookingCreatedText,
  bookingLateText,
  bookingRequestedText,
  bookingUnassignedText,
  memberAbonementEndedText,
  waitlistEnrolledText,
} from './booking.texts.js';
import { clientBotNoticeText, clientWaitingText } from './client-bot.texts.js';
import { aiNoticeText } from './ai-notice.text.js';
import { invitationAcceptedText } from './invitation-accepted.text.js';
import { lowStockText } from './low-stock.text.js';
import {
  abonementsExpiringText,
  certificatesExpiringText,
} from './loyalty-expiring.texts.js';
import { requestsUnansweredText } from './requests-unanswered.text.js';
import { reviewCreatedText } from './review.text.js';
import { scheduleEndingText } from './schedule-ending.text.js';
import {
  smsBalanceLowText,
  smsFailedText,
  smsServiceFailedText,
} from './sms.texts.js';
import { subscriptionNoticeText } from './subscription.text.js';
import { timeClosedText } from './time-closed.text.js';
import { transferText } from './transfer.text.js';

/** The words of a notification as of its data: the bell and the bot show the same ones. */
export function staffNotificationText(
  data: StaffNotificationData,
  context: StaffNotificationTextContext,
): TelegramCardText {
  switch (data.kind) {
    case StaffNotificationKind.BOOKING_CREATED:
      return bookingCreatedText(data, context);
    case StaffNotificationKind.BOOKING_REQUESTED:
      return bookingRequestedText(data, context);
    case StaffNotificationKind.BOOKING_CHANGED:
      return bookingChangedText(data, context);
    case StaffNotificationKind.BOOKING_CANCELLED:
      return bookingCancelledText(data, context);
    case StaffNotificationKind.BOOKING_UNASSIGNED:
      return bookingUnassignedText(data, context);
    case StaffNotificationKind.MEMBER_ABONEMENT_ENDED:
      return memberAbonementEndedText(data, context);
    case StaffNotificationKind.WAITLIST_ENROLLED:
      return waitlistEnrolledText(data, context);
    case StaffNotificationKind.CLIENT_LATE:
      return bookingLateText(data, context);
    case StaffNotificationKind.REVIEW_CREATED:
      return reviewCreatedText(data, context);
    case StaffNotificationKind.SMS_FAILED:
      return smsFailedText(data, context);
    case StaffNotificationKind.SMS_SERVICE_FAILED:
      return smsServiceFailedText(data, context);
    case StaffNotificationKind.SMS_BALANCE_LOW:
      return smsBalanceLowText(data, context);
    case StaffNotificationKind.LOW_STOCK:
      return lowStockText(data, context);
    case StaffNotificationKind.SUBSCRIPTION_NOTICE:
      return subscriptionNoticeText(data, context);
    case StaffNotificationKind.AI_NOTICE:
      return aiNoticeText(data, context);
    case StaffNotificationKind.CLIENT_WAITING:
      return clientWaitingText(data, context);
    case StaffNotificationKind.CLIENT_BOT_NOTICE:
      return clientBotNoticeText(data, context);
    case StaffNotificationKind.REQUESTS_UNANSWERED:
      return requestsUnansweredText(data, context);
    case StaffNotificationKind.SCHEDULE_ENDING:
      return scheduleEndingText(data, context);
    case StaffNotificationKind.TRANSFER_RECEIVED:
    case StaffNotificationKind.TRANSFER_CANCELLED:
      return transferText(data, context);
    case StaffNotificationKind.INVITATION_ACCEPTED:
      return invitationAcceptedText(data, context);
    case StaffNotificationKind.CERTIFICATES_EXPIRING:
      return certificatesExpiringText(data, context);
    case StaffNotificationKind.ABONEMENTS_EXPIRING:
      return abonementsExpiringText(data, context);
    case StaffNotificationKind.TIME_CLOSED:
      return timeClosedText(data, context);
  }
}
