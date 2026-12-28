import { LastContact } from './last-contact.interface.js';

/** What a line adds to its reasons; by the id of the business, the person or the request. */
export interface AttentionExtras {
  lastContacts: Map<string, LastContact>;
  /** The last reminder about the present end of access; one about an earlier end does not count. */
  noticesSentAt: Map<string, Date>;
}
