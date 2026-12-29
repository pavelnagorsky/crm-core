import { AssistantAction, AssistantRequest } from '@prisma/client';
import { AiMessage } from '../../ai-model/interfaces/ai-model.interface.js';
import { actionForModel } from './action-view.js';
import { hideContacts } from '../../ai-model/rules/hide-contacts.js';
import { OFFER_CHOICES } from './offer-choices.js';

export type HistoryRow = Pick<
  AssistantRequest,
  'id' | 'text' | 'answer' | 'choices' | 'clarifies' | 'records' | 'finishedAt'
> & { action: AssistantAction | null };

/** Some services take only letters and digits, nine of them. */
const callIdOf = (id: string) => id.replaceAll('-', '').slice(0, 9);

/** The card shows the name; a hidden number in its place would teach the model to send one. */
const withoutPhone = (key: string, value: unknown) =>
  key === 'phone' ? undefined : value;

/**
 * The talk as the model led it: buttons and actions go back as its own calls with their answers. Told in plain words
 * they would teach it to write a card instead of calling the tool. Some services refuse a question right after the
 * answer of a tool, so a word of the assistant stands between them.
 */
export function historyMessages(
  rows: readonly HistoryRow[],
  now: Date,
): AiMessage[] {
  return rows.flatMap((row): AiMessage[] => {
    const { id, text, answer, choices, clarifies, action } = row;
    if (!text || !answer) return [];
    const question: AiMessage = { role: 'user', content: text };
    const called = (name: string, input: unknown, result: string) => [
      question,
      {
        role: 'assistant' as const,
        content: '',
        toolCalls: [
          {
            id: callIdOf(id),
            name,
            arguments: hideContacts(JSON.stringify(input, withoutPhone)),
          },
        ],
      },
      {
        role: 'tool' as const,
        callId: callIdOf(id),
        content: hideContacts(result),
      },
      { role: 'assistant' as const, content: 'Показано.', toolCalls: [] },
    ];
    if (action)
      return called(action.tool, action.input, actionForModel(action, now));
    if (choices.length)
      return called(
        OFFER_CHOICES.name,
        { text: answer, choices, clarifies },
        'Человек увидел ответ с этими кнопками.',
      );
    return [question, { role: 'assistant', content: answer, toolCalls: [] }];
  });
}
