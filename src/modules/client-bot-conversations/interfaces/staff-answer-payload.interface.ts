import { TextSpan } from '../../client-bot/interfaces/text-span.interface.js';

/** `ClientBotMessage.payload` of an answer of the salon. */
export interface StaffAnswerPayload {
  lines: TextSpan[][];
}
