import { StaffCoalescedNotificationDefinition } from './staff-coalesced-notification-definition.interface.js';
import { StaffInstantNotificationDefinition } from './staff-instant-notification-definition.interface.js';

/** A registered staff notification: what event makes it, for whom, and what it says. */
export type StaffNotificationDefinition =
  StaffInstantNotificationDefinition | StaffCoalescedNotificationDefinition;
