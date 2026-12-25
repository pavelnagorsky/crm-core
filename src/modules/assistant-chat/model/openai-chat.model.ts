import { Injectable } from '@nestjs/common';
import { setTimeout as pause } from 'node:timers/promises';
import regularExpressions from '../../../shared/regular-expressions.js';
import { AiSettings } from '../../ai-allowance/services/ai-settings.service.js';
import {
  AiCompletion,
  AiCompletionInput,
  AiMessage,
  AiUsage,
} from '../interfaces/ai-model.interface.js';
import { estimateCost, lostUsage } from '../rules/estimate-usage.js';
import { AiModel, AiRefusal } from './ai-model.js';

/** An answer itself is under 1 500. */
const MAX_OUTPUT_TOKENS = 2_000;
const RETRY_PAUSE_MS = 1_000;
/** The connection was never made, so the service has nothing to charge for. */
const NOT_REACHED = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
]);

interface ChatAnswer {
  error?: { message?: unknown };
  choices?: {
    finish_reason?: string | null;
    error?: unknown;
    message?: {
      content?: string | null;
      tool_calls?: {
        id?: string;
        function?: { name?: string; arguments?: string };
      }[];
    };
  }[];
  usage?: Record<string, unknown>;
}

/** The format of OpenAI Chat Completions, spoken by most services. */
@Injectable()
export class OpenAiChatModel extends AiModel {
  constructor(private readonly settings: AiSettings) {
    super();
  }

  get name(): string {
    return this.settings.config?.model ?? '';
  }

  /** One repeat when the service is busy: nothing was generated, so nothing is paid twice. */
  async complete(input: AiCompletionInput): Promise<AiCompletion> {
    let response = await this.request(input);
    if (response.status === 429 || response.status >= 500) {
      await response.body?.cancel();
      await pause(RETRY_PAUSE_MS, undefined, { signal: input.signal });
      response = await this.request(input);
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new AiRefusal(`ai model answered ${response.status}`);
    }
    return readAnswer((await response.json()) as ChatAnswer, input);
  }

  private async request({
    messages,
    tools,
    mayCallTools,
    signal,
  }: AiCompletionInput): Promise<Response> {
    const { config } = this.settings;
    if (!config) throw new AiRefusal('ai model is not configured');
    const base = config.baseUrl.replace(regularExpressions.trailingSlashes, '');
    return fetch(`${base}/chat/completions`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        messages: messages.map(toChatMessage),
        temperature: 0.2,
        max_tokens: MAX_OUTPUT_TOKENS,
        ...(tools.length > 0 && {
          tools: tools.map((tool) => ({ type: 'function', function: tool })),
          tool_choice: mayCallTools ? 'auto' : 'none',
        }),
        // Thoughts would have to be sent back with every step, and they are paid for. The field is of OpenRouter.
        reasoning: { effort: 'none' },
      }),
      signal,
    }).catch((error: unknown) => {
      const code = connectionCode(error);
      if (code && NOT_REACHED.has(code))
        throw new AiRefusal(`ai model is not reached: ${code}`);
      throw error;
    });
  }
}

/** fetch hides the reason of the network in `cause`. */
function connectionCode(error: unknown): string | undefined {
  const cause = error instanceof Error ? error.cause : undefined;
  if (!(cause instanceof Error) || !('code' in cause)) return undefined;
  return typeof cause.code === 'string' ? cause.code : undefined;
}

function toChatMessage(message: AiMessage): Record<string, unknown> {
  if (message.role === 'tool')
    return {
      role: 'tool',
      tool_call_id: message.callId,
      content: message.content,
    };
  if (message.role !== 'assistant' || !message.toolCalls.length)
    return { role: message.role, content: message.content };
  return {
    role: 'assistant',
    content: message.content || null,
    tool_calls: message.toolCalls.map(({ id, name, arguments: input }) => ({
      id,
      type: 'function',
      function: { name, arguments: input },
    })),
  };
}

/**
 * Some services answer 200 with an error inside, also next to the part said before it: an empty answer then, so it is asked
 * once more, and what was spent is counted all the same.
 */
function readAnswer(
  { error, choices, usage }: ChatAnswer,
  input: AiCompletionInput,
): AiCompletion {
  const first = choices?.[0];
  const failed = error || first?.error || first?.finish_reason === 'error';
  const choice = failed ? undefined : first;
  const message = choice?.message;
  return {
    text: message?.content?.trim() ?? '',
    isCut: choice?.finish_reason === 'length',
    toolCalls: (message?.tool_calls ?? []).map((call, index) => ({
      id: call.id || `call${index}`,
      name: call.function?.name ?? '',
      arguments: call.function?.arguments ?? '',
    })),
    usage: readUsage(usage) ?? lostUsage(input),
  };
}

/** null: the service told nothing, but it was paid. */
function readUsage(usage: ChatAnswer['usage']): AiUsage | null {
  const inputTokens = Math.trunc(amount(usage?.prompt_tokens));
  const outputTokens = Math.trunc(amount(usage?.completion_tokens));
  if (!inputTokens && !outputTokens && !amount(usage?.cost)) return null;
  return {
    inputTokens,
    outputTokens,
    cost: amount(usage?.cost) || estimateCost(inputTokens, outputTokens),
  };
}

/** A service may count its own way: a strange number must not lose the answer. */
const amount = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
