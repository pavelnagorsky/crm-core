import { StaffNotificationEvent } from '@prisma/client';
import { StaffNotificationPayload } from './staff-notification-payload.interface.js';

/** One event for the people it reaches, delivered at once. */
export interface StaffNotificationDraft {
  locationId: string;
  event: StaffNotificationEvent;
  byClient: boolean;
  bookingId: string | null;
  reviewId: string | null;
  payload: StaffNotificationPayload;
}
