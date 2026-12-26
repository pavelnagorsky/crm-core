import {
  AiCompletionInput,
  AiUsage,
} from '../interfaces/ai-model.interface.js';

/** US dollars a token, above what the models we would take cost: the ceiling of a day must not be fooled. */
const PRICE = { input: 0.000_001, output: 0.000_005 };
const CHARS_PER_TOKEN = 3;
/** Written by the time an answer is broken off. */
const LOST_OUTPUT_TOKENS = 1_000;

/** For a service that does not tell the money. */
export const estimateCost = (inputTokens: number, outputTokens: number) =>
  inputTokens * PRICE.input + outputTokens * PRICE.output;

/** An answer broken off by «stop», the timeout or a deploy: the service bills it and tells nothing. */
export function lostUsage({ messages, tools }: AiCompletionInput): AiUsage {
  const inputTokens = Math.ceil(
    JSON.stringify([messages, tools]).length / CHARS_PER_TOKEN,
  );
  return {
    inputTokens,
    outputTokens: LOST_OUTPUT_TOKENS,
    cost: estimateCost(inputTokens, LOST_OUTPUT_TOKENS),
  };
}
