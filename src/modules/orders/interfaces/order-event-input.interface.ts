import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { OrderEventData } from './order-event-data.interface.js';

/** An order fact for OrderEvents.publish. */
export interface OrderEventInput {
  /** `clientId` goes into the event data unless `data.clientId` names the client before the change. */
  order: { id: string; locationId: string; clientId: string | null };
  actor: AuditActor;
  /** Pass it when at hand; otherwise the publisher takes the brand of the location. */
  brandId?: string | null;
  data?: Omit<OrderEventData, 'orderId'>;
  /** The order history entry; none when the entry of the same action has it. */
  audit?: {
    eventType: AuditEvent;
    actionType: AuditActionType;
    payload: Record<string, unknown>;
  };
}
