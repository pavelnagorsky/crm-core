import { AiModel, AiRefusal } from '../ai-model.js';
import {
  AiCompletion,
  AiCompletionInput,
  AiToolCall,
  AiUsage,
} from '../interfaces/ai-model.interface.js';
import { AiRunUsage } from '../interfaces/ai-run-usage.interface.js';
import { lostUsage } from './estimate-usage.js';

export function nothingSpent(): AiRunUsage {
  return { steps: 0, inputTokens: 0, outputTokens: 0, cost: 0 };
}

/** One step of the model, counted in `spent`. An empty answer happens by chance, so it is asked for once more. */
export async function askModel(
  model: AiModel,
  input: AiCompletionInput,
  spent: AiRunUsage,
): Promise<AiCompletion> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    input.signal.throwIfAborted();
    const said = await model.complete(input).catch((error: unknown) => {
      // Broken off on the way: the service may have answered, so it is counted as paid for.
      if (!(error instanceof AiRefusal)) spend(spent, lostUsage(input));
      throw error;
    });
    spend(spent, said.usage);
    if (said.text || (input.mayCallTools && said.toolCalls.length)) return said;
  }
  throw new Error('the model gave an empty answer');
}

/** undefined: broken JSON. */
export function readCall(call: AiToolCall): unknown {
  try {
    return JSON.parse(call.arguments || '{}');
  } catch {
    return undefined;
  }
}

/** Broken JSON sent back makes some services refuse the whole request. */
export function repeatableCalls(calls: readonly AiToolCall[]): AiToolCall[] {
  return calls.map((call) =>
    readCall(call) === undefined ? { ...call, arguments: '{}' } : call,
  );
}

function spend(spent: AiRunUsage, usage: AiUsage): void {
  spent.steps++;
  spent.inputTokens += usage.inputTokens;
  spent.outputTokens += usage.outputTokens;
  spent.cost += usage.cost;
}
