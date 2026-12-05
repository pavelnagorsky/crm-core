import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { EmailReference } from '../interfaces/email-reference.interface.js';

export abstract class AbstractNotification {
  abstract readonly audience: NotificationAudience;

  /** What the notification is about, for the delivery log. */
  reference(): EmailReference {
    return {};
  }
}
