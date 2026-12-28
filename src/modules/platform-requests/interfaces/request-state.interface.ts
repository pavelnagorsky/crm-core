import { PlatformRequest } from '@prisma/client';

/** What changes together: the status and who waits for whom. */
export type RequestState = Pick<
  PlatformRequest,
  'status' | 'waitingSince' | 'resolvedAt'
>;
