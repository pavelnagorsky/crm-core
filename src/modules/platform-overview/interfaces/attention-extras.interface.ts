import { PlatformNote } from '@prisma/client';

/** What a line adds to its reasons; by the id of the business or the person. */
export interface AttentionExtras {
  lastNotes: Map<string, PlatformNote>;
  /** The last email about the end of access. */
  noticesSentAt: Map<string, Date>;
}
