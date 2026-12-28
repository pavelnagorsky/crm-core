import { PlatformRequestChannel } from '@prisma/client';

/** Filters of the list without the tab: the tab numbers follow them. */
export interface RequestFilter {
  channel?: PlatformRequestChannel[];
  from?: string;
  to?: string;
  brandId?: string;
  userId?: string;
  search?: string;
}
