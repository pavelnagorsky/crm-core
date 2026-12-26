import { OfferedAction } from './offered-action.interface.js';

export interface AssistantAnswer {
  text: string;
  choices: string[];
  clarifies: boolean;
  /** Shown instead of the text, with buttons. */
  action?: OfferedAction;
}
