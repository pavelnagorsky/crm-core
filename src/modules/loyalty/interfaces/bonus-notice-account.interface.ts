import { BonusAccountTimeline } from './bonus-account-timeline.interface.js';

/** A bonus account with its client, read for a notice to that client. */
export interface BonusNoticeAccount extends BonusAccountTimeline {
  client: {
    firstName: string;
    lastName: string;
    phone: string | null;
    email: string | null;
  };
}
