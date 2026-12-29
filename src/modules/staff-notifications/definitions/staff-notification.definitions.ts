import { StaffNotificationDefinition } from '../interfaces/staff-notification-definition.type.js';
import { aiNotice } from './ai-notice.definition.js';
import { abonementsExpiring } from './abonements-expiring.definition.js';
import { certificatesExpiring } from './certificates-expiring.definition.js';
import { clientBookingCancelled } from './client-booking-cancelled.definition.js';
import { clientLate } from './client-late.definition.js';
import { clientBookingCreated } from './client-booking-created.definition.js';
import { clientBookingRequested } from './client-booking-requested.definition.js';
import { clientBookingRescheduled } from './client-booking-rescheduled.definition.js';
import { clientBotNotice } from './client-bot-notice.definition.js';
import { clientWaiting } from './client-waiting.definition.js';
import { colleagueBookingChange } from './colleague-booking-change.definition.js';
import { invitationAccepted } from './invitation-accepted.definition.js';
import { lowStock } from './low-stock.definition.js';
import { memberAbonementEnded } from './member-abonement-ended.definition.js';
import { waitlistEnrolled } from './waitlist-enrolled.definition.js';
import { reviewCreated } from './review-created.definition.js';
import { scheduleEnding } from './schedule-ending.definition.js';
import { smsBalanceLow } from './sms-balance-low.definition.js';
import { smsFailed } from './sms-failed.definition.js';
import { smsServiceFailed } from './sms-service-failed.definition.js';
import { subscriptionNotice } from './subscription-notice.definition.js';
import {
  transferCancelled,
  transferReceived,
} from './transfer-received.definition.js';
import { timeClosed } from './time-closed.definition.js';
import { requestsUnanswered } from './requests-unanswered.definition.js';

/** Every staff notification. A new one is a definition file added here. */
export const STAFF_NOTIFICATION_DEFINITIONS: readonly StaffNotificationDefinition[] =
  [
    clientBookingCreated,
    clientBookingRequested,
    clientBookingRescheduled,
    clientBookingCancelled,
    clientLate,
    colleagueBookingChange,
    reviewCreated,
    smsFailed,
    smsServiceFailed,
    lowStock,
    subscriptionNotice,
    aiNotice,
    requestsUnanswered,
    scheduleEnding,
    smsBalanceLow,
    transferReceived,
    transferCancelled,
    invitationAccepted,
    certificatesExpiring,
    abonementsExpiring,
    memberAbonementEnded,
    waitlistEnrolled,
    clientWaiting,
    clientBotNotice,
    timeClosed,
  ];
