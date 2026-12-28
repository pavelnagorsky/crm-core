export type AiMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls: AiToolCall[] }
  | { role: 'tool'; callId: string; content: string };

export interface AiToolCall {
  id: string;
  name: string;
  /** JSON as the model wrote it: may be broken. */
  arguments: string;
}

export interface AiToolSpec {
  name: string;
  description: string;
  /** JSON Schema of the input. */
  parameters: Record<string, unknown>;
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
  /** US dollars; an estimate when the service does not tell. */
  cost: number;
}

export interface AiCompletion {
  text: string;
  /** The text did not fit into the limit of the service. */
  isCut: boolean;
  toolCalls: AiToolCall[];
  usage: AiUsage;
}

export interface AiCompletionInput {
  messages: AiMessage[];
  tools: AiToolSpec[];
  /** false: the last step, only a text. */
  mayCallTools: boolean;
  signal: AbortSignal;
}
