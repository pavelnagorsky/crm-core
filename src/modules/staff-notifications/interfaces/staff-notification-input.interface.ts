import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import type { StaffNoticeReader } from '../services/staff-notice-reader.service.js';
import { StaffNotificationAudience } from './staff-notification-audience.interface.js';
import { StaffNotificationData } from './staff-notification-data.type.js';
import { StaffNotificationDefinitionScope } from './staff-notification-definition-scope.type.js';
import { StaffNotificationEmail } from './staff-notification-email.type.js';
import { StaffNotificationEventOf } from './staff-notification-event-of.type.js';
import { StaffNotificationLink } from './staff-notification-link.type.js';
import { StaffNotificationPlace } from './staff-notification-place.interface.js';
import { StaffNotificationViewer } from './staff-notification-viewer.interface.js';

/** `defineStaffNotification` of a notification delivered at once. */
export interface StaffNotificationInput<
  TOn extends readonly DomainEventType<unknown>[],
  TSource extends StaffNotificationPlace,
> {
  name: string;
  on: TOn;
  when?: (event: StaffNotificationEventOf<TOn>) => boolean;
  /** `location` by default. */
  scope?: StaffNotificationDefinitionScope;
  kind: StaffNotificationKind;
  topic: StaffNotificationTopic;
  byClient?: boolean;
  /** The author of the event gets it too; false by default. */
  notifyActor?: boolean;
  /** Reads what the text needs; null: nothing to tell. */
  source: (
    event: StaffNotificationEventOf<TOn>,
    reader: StaffNoticeReader,
  ) => Promise<TSource | null>;
  audience: StaffNotificationAudience<TSource, StaffNotificationEventOf<TOn>>;
  /**
   * The text data of one recipient: whole, or their part when they get it only as a master or a
   * named person. Null: nothing for them, no row.
   */
  data: (
    source: TSource,
    event: StaffNotificationEventOf<TOn>,
    viewer: StaffNotificationViewer,
  ) => StaffNotificationData | null;
  link: (
    source: TSource,
    event: StaffNotificationEventOf<TOn>,
    viewer: StaffNotificationViewer,
  ) => StaffNotificationLink;
  email: StaffNotificationEmail | null;
  coalesce?: false;
}
