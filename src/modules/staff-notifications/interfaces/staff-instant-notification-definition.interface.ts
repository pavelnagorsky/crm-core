import { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import type { StaffNoticeReader } from '../services/staff-notice-reader.service.js';
import { StaffNotificationDefinitionBase } from './staff-notification-definition-base.interface.js';
import { StaffNotificationDraft } from './staff-notification-draft.interface.js';
import { StaffNotificationKindSpec } from './staff-notification-kind-spec.interface.js';

/** A notification of one kind, delivered at once. */
export interface StaffInstantNotificationDefinition extends StaffNotificationDefinitionBase {
  coalesce: false;
  spec: StaffNotificationKindSpec;
  /** Null: the event tells nothing (a deleted booking, a test SMS). */
  compose(
    event: DomainEventMessage,
    reader: StaffNoticeReader,
  ): Promise<StaffNotificationDraft | null>;
}
