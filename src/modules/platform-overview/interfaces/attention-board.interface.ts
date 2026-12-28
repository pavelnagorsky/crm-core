import { AttentionLine } from './attention-line.interface.js';
import { SnoozedSignal } from './snoozed-signal.interface.js';

export interface AttentionBoard {
  today: AttentionLine[];
  watch: AttentionLine[];
  snoozed: SnoozedSignal[];
}
