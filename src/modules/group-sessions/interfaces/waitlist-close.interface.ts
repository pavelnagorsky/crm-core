import { GroupWaitlistStatus } from '@prisma/client';

/** Why a guest is not waiting any more, without a booking. */
export interface WaitlistClose {
  status: Extract<GroupWaitlistStatus, 'LEFT' | 'REMOVED' | 'FAILED'>;
  /** Error code of FAILED. */
  failReason?: string;
}
