import { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import type { StaffNoticeReader } from '../services/staff-notice-reader.service.js';
import { StaffNoticeChange } from './staff-notice-change.interface.js';
import { StaffNotificationDefinitionBase } from './staff-notification-definition-base.interface.js';
import { StaffNotificationKindSpec } from './staff-notification-kind-spec.interface.js';

/**
 * Colleagues' changes of a booking: each master before and after gets one row that later changes
 * fold into, delivered 2 minutes after the last of them; the kind is worked out at delivery.
 */
export interface StaffCoalescedNotificationDefinition extends StaffNotificationDefinitionBase {
  coalesce: true;
  /** The kinds the folded changes can add up to. */
  outcomes: readonly StaffNotificationKindSpec[];
  /** Null: the booking is gone or the event changed nothing that matters. */
  change(
    event: DomainEventMessage,
    reader: StaffNoticeReader,
  ): Promise<StaffNoticeChange | null>;
}
