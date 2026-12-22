import { ToolResult } from '../interfaces/tool-result.interface.js';

/** A successful answer: lines joined by line breaks, empty lines dropped. */
export function toolText(
  lines: string | readonly (string | null | undefined | false)[],
  extra: Omit<ToolResult, 'text' | 'isError'> = {},
): ToolResult {
  const text =
    typeof lines === 'string'
      ? lines
      : lines.filter((line): line is string => !!line).join('\n');
  return { ...extra, text };
}

/** A refusal the model can act on: what is wrong and the next step. */
export function toolError(text: string, errorCode?: string): ToolResult {
  return { text, isError: true, errorCode };
}
