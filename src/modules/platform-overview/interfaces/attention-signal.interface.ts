import {
  PlatformAttentionReason,
  PlatformNote,
  PlatformRequest,
} from '@prisma/client';
import { OpenPayment } from '../../billing/interfaces/open-payment.interface.js';
import { PlatformBusinessRow } from '../../platform-businesses/interfaces/platform-business-row.interface.js';
import { AttentionUser } from './attention-user.interface.js';

/** One reason to look at a business or a person. */
export interface AttentionSignal {
  reason: PlatformAttentionReason;
  /** Id of the business, the person or a request from nobody we know. */
  subjectId: string;
  business: PlatformBusinessRow | null;
  user: AttentionUser | null;
  /** Marks the case itself: a snooze of an earlier case does not hide a new one. */
  marker: string;
  /** What the lines are sorted by: the earliest first. */
  dueAt: Date;
  payment?: OpenPayment;
  note?: PlatformNote;
  /** The one that waits, or the one the promise is about. */
  request?: PlatformRequest;
}
