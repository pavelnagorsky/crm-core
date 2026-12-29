import { AnswerLink } from './answer-link.interface.js';
import { AnswerRecord } from './answer-record.interface.js';
import { OfferedAction } from './offered-action.interface.js';

export interface AssistantAnswer {
  text: string;
  choices: string[];
  clarifies: boolean;
  /** Shown instead of the text, with buttons. */
  action?: OfferedAction;
  /** Buttons that open the cards the answer names. */
  records?: AnswerRecord[];
  link?: AnswerLink;
  /** Nothing of use was said: not counted in the allowance. */
  isFree?: boolean;
}
