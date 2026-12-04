import { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { StaffNotificationDefinitionScope } from './staff-notification-definition-scope.type.js';
import { StaffNotificationReach } from './staff-notification-reach.interface.js';

/** What every definition has: the events it reacts to and who it can reach. */
export interface StaffNotificationDefinitionBase {
  /** For logs. */
  name: string;
  on: readonly DomainEventType<unknown>[];
  scope: StaffNotificationDefinitionScope;
  /** The client did it: «Отменена клиентом». */
  byClient: boolean;
  /** The author of the event gets it too (low stock after their own document). */
  notifyActor: boolean;
  reach: StaffNotificationReach;
  /** The event is of this definition (`on` matched): e.g. only clients' actions. */
  applies(event: DomainEventMessage): boolean;
}
