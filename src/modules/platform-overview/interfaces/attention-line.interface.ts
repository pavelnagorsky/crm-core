import { PlatformAttentionReason } from '@prisma/client';
import { AttentionSignal } from './attention-signal.interface.js';

/** One business, one line: the most urgent reason, the others go to `also`. */
export interface AttentionLine extends AttentionSignal {
  also: PlatformAttentionReason[];
}
