import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import type { StaffNoticeReader } from '../services/staff-notice-reader.service.js';
import { StaffNotificationAudience } from './staff-notification-audience.interface.js';
import { StaffNotificationData } from './staff-notification-data.type.js';
import { StaffNotificationDefinitionScope } from './staff-notification-definition-scope.type.js';
import { StaffNotificationEmail } from './staff-notification-email.type.js';
import { StaffNotificationEventOf } from './staff-notification-event-of.type.js';
import { StaffNotificationLink } from './staff-notification-link.type.js';
import { StaffNotificationSource } from './staff-notification-source.interface.js';

/** `defineStaffNotification` of a notification delivered at once. */
export interface StaffNotificationInput<
  TOn extends readonly DomainEventType<unknown>[],
  TSource extends StaffNotificationSource,
> {
  name: string;
  on: TOn;
  when?: (event: StaffNotificationEventOf<TOn>) => boolean;
  /** `location` by default. */
  scope?: StaffNotificationDefinitionScope;
  kind: StaffNotificationKind;
  topic: StaffNotificationTopic;
  byClient?: boolean;
  /** Reads what the text needs; null: nothing to tell. */
  source: (
    event: StaffNotificationEventOf<TOn>,
    reader: StaffNoticeReader,
  ) => Promise<TSource | null>;
  audience: StaffNotificationAudience<TSource>;
  data: (
    source: TSource,
    event: StaffNotificationEventOf<TOn>,
  ) => StaffNotificationData;
  link: (
    source: TSource,
    event: StaffNotificationEventOf<TOn>,
  ) => StaffNotificationLink;
  email: StaffNotificationEmail | null;
  coalesce?: false;
}
