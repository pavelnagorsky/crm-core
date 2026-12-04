import { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import {
  DomainEventData,
  DomainEventType,
} from '../../domain-events/interfaces/domain-event-type.interface.js';

/** The message of any of the listed event types. */
export type StaffNotificationEventOf<
  TOn extends readonly DomainEventType<unknown>[],
> = DomainEventMessage<DomainEventData<TOn[number]>>;
