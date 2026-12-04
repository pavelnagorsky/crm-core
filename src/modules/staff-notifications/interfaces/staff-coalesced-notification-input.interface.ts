import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { StaffNoticeBooking } from './staff-notice-booking.interface.js';
import { StaffNoticeSnapshot } from './staff-notice-snapshot.interface.js';
import { StaffNotificationEventOf } from './staff-notification-event-of.type.js';
import { StaffNotificationKindSpec } from './staff-notification-kind-spec.interface.js';

/** `defineStaffNotification` of colleagues' changes of a booking folded for 2 minutes. */
export interface StaffCoalescedNotificationInput<
  TOn extends readonly DomainEventType<unknown>[],
> {
  name: string;
  on: TOn;
  when?: (event: StaffNotificationEventOf<TOn>) => boolean;
  coalesce: true;
  bookingId: (event: StaffNotificationEventOf<TOn>) => string;
  /** The booking as the change found it; null: the change created it. */
  before: (
    event: StaffNotificationEventOf<TOn>,
    booking: StaffNoticeBooking,
  ) => StaffNoticeSnapshot | null;
  outcomes: readonly StaffNotificationKindSpec[];
}
