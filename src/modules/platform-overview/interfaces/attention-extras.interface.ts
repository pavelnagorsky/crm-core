import { PlatformNote } from '@prisma/client';

/** What a line adds to its reasons; by the id of the business or the person. */
export interface AttentionExtras {
  lastNotes: Map<string, PlatformNote>;
  /** The last reminder about the present end of access; one about an earlier end does not count. */
  noticesSentAt: Map<string, Date>;
}
