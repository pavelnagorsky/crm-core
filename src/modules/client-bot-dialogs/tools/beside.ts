import { z } from 'zod';
import { AiToolCall } from '../../ai-model/interfaces/ai-model.interface.js';
import { readCall } from '../../ai-model/rules/ask-model.js';
import { DIALOG_ANSWER_LENGTH } from '../constants/dialog-limits.constants.js';

export const CALL_ADMIN = 'call_admin';

/**
 * People ask several things in one message: «запишите на среду, а парковка есть? и вернёте, если не понравится?». A tool
 * ends the answer, so whatever it leaves out goes beside it.
 */
export const say = z
  .string()
  .trim()
  .max(DIALOG_ANSWER_LENGTH)
  .optional()
  .describe(
    'Words sent before it: the answer from the data to the other questions of the same message. Leave out when there are none, never announce the tool.',
  );

export const alsoAskAdmin = z
  .boolean()
  .optional()
  .describe(
    'true when the message also has something only a person of the salon answers: it is passed on together with this.',
  );

const besideSchema = z.object({
  say: z.string().trim().optional(),
  also_ask_admin: z.boolean().optional(),
});

/** Beside the call that ends the answer; a person called in the same step is asked too. */
export function besideOf(
  ending: AiToolCall,
  calls: readonly AiToolCall[],
): { words: string; asksAdmin: boolean } {
  const admin = calls.filter(
    (call) => call !== ending && call.name === CALL_ADMIN,
  );
  const inputs = [ending, ...admin].map(
    (call) => besideSchema.safeParse(readCall(call)).data,
  );
  return {
    words: inputs.flatMap((input) => input?.say || []).join(' '),
    asksAdmin: admin.length > 0 || !!inputs[0]?.also_ask_admin,
  };
}
