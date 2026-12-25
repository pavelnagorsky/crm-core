import { TOOL_TEXT } from '../constants/tool-error-messages.js';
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

/** A refusal only the model can act on: what is wrong with the call and the next step. */
export function toolError(text: string, errorCode?: string): ToolResult {
  return { text, isError: true, errorCode };
}

/** A refusal the person reads too, under the button; `advice` on how to call the tool again is for the model alone. */
export function toolRefusal(
  forPerson: string,
  errorCode: string,
  advice = '',
): ToolResult {
  const text = advice ? `${forPerson} ${advice}` : forPerson;
  return { text, forPerson, isError: true, errorCode };
}

/** Never connected, or lost between the card and the press. */
export const locationNotConnected = (): ToolResult =>
  toolRefusal(
    'Нет доступа к этому филиалу.',
    'LOCATION_NOT_CONNECTED',
    'Возьмите location_id из списка доступных филиалов.',
  );

/** The connection has several locations and the call names none. */
export const locationRequired = (): ToolResult =>
  toolError(TOOL_TEXT.locationRequired, 'LOCATION_REQUIRED');
