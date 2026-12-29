import { InviteReasonKind } from '../enums/invite-reason-kind.enum.js';

export interface InviteReason {
  kind: InviteReasonKind;
  /** The usual term in days; null for `LONG_AGO`. */
  everyDays: number | null;
  /** Days from the last visit to the day the client is invited to. */
  passedDays: number;
}
