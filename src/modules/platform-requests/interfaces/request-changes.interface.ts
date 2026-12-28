import { PlatformRequestStatus } from '@prisma/client';

export interface RequestChanges {
  status?: PlatformRequestStatus;
  userId?: string | null;
  brandId?: string | null;
  /** The person rejected as «Возможно, это …». */
  dismissUserId?: string;
}
