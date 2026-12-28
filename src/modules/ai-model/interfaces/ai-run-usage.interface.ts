import { AiUsage } from './ai-model.interface.js';

/** All steps of one answer. Grows while it is made, so a failure keeps what was spent. */
export interface AiRunUsage extends AiUsage {
  steps: number;
}
