import { StaffNotificationDefinition } from '../interfaces/staff-notification-definition.type.js';
import { clientBookingCancelled } from './client-booking-cancelled.definition.js';
import { clientBookingConfirmed } from './client-booking-confirmed.definition.js';
import { clientBookingCreated } from './client-booking-created.definition.js';
import { clientBookingRequested } from './client-booking-requested.definition.js';
import { clientBookingRescheduled } from './client-booking-rescheduled.definition.js';
import { colleagueBookingChange } from './colleague-booking-change.definition.js';
import { lowStock } from './low-stock.definition.js';
import { reviewCreated } from './review-created.definition.js';
import { smsFailed } from './sms-failed.definition.js';
import { smsServiceFailed } from './sms-service-failed.definition.js';

/** Every staff notification. A new one is a definition file added here. */
export const STAFF_NOTIFICATION_DEFINITIONS: readonly StaffNotificationDefinition[] =
  [
    clientBookingCreated,
    clientBookingRequested,
    clientBookingRescheduled,
    clientBookingCancelled,
    clientBookingConfirmed,
    colleagueBookingChange,
    reviewCreated,
    smsFailed,
    smsServiceFailed,
    lowStock,
  ];
