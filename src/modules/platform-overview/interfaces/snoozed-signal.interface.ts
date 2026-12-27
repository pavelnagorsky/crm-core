import { AttentionSignal } from './attention-signal.interface.js';

export interface SnoozedSignal extends AttentionSignal {
  until: Date;
}
