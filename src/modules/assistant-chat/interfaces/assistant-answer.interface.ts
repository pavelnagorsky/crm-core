import { AiUsage } from './ai-model.interface.js';
import { OfferedAction } from './offered-action.interface.js';

export interface AssistantAnswer {
  text: string;
  choices: string[];
  clarifies: boolean;
  /** Shown instead of the text, with buttons. */
  action?: OfferedAction;
}

/** Grows while the answer is made, so a failure keeps what was spent. */
export interface AssistantSpending extends AiUsage {
  steps: number;
}
