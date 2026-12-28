import { PlatformAttentionReason } from '@prisma/client';
import { AttentionBoard } from './attention-board.interface.js';
import { AttentionExtras } from './attention-extras.interface.js';

export interface AttentionReport extends AttentionBoard, AttentionExtras {
  /** Reasons that could not be read: the block must not say that there is nothing to do. */
  failed: PlatformAttentionReason[];
}
