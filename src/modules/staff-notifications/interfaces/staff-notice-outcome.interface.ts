import { StaffNotificationEvent } from '@prisma/client';

/** What a person hears about colleagues' changes of a booking folded into one notification. */
export interface StaffNoticeOutcome {
  event: StaffNotificationEvent;
  /** BOOKING_CHANGED that moved the start. */
  previousStartAt: Date | null;
}
