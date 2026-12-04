import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { StaffNotificationEmail } from './staff-notification-email.type.js';

/** A kind a definition delivers: its settings row and its email. */
export interface StaffNotificationKindSpec {
  kind: StaffNotificationKind;
  /** The «Мои» settings row that switches it on and off. */
  topic: StaffNotificationTopic;
  /** Null: the bell only. */
  email: StaffNotificationEmail | null;
}
