import { z } from 'zod';
import { AiToolSpec } from '../../ai-model/interfaces/ai-model.interface.js';
import { AssistantAnswer } from '../interfaces/assistant-answer.interface.js';
import { toolSpec } from '../../ai-model/rules/tool-spec.js';

export const MAX_CHOICES = 6;
const CHOICE_LENGTH = 40;

const input = z.object({
  text: z
    .string()
    .trim()
    .min(1)
    .describe(
      'The whole message above the buttons, the person sees nothing else. First what you found and why the asked does not fit («Дмитрий в понедельник не работает»), then the question.',
    ),
  choices: z
    .array(z.string().trim().min(1))
    .min(1)
    .describe(
      `Up to ${MAX_CHOICES} buttons, each up to ${CHOICE_LENGTH} characters, in the words of the person: «14:00», «Ольга», «Показать завтра».`,
    ),
  clarifies: z
    .boolean()
    .describe(
      'true: you ask for a missing detail; false: these are next steps.',
    ),
});

export const OFFER_CHOICES: AiToolSpec = toolSpec({
  name: 'offer_choices',
  description:
    'Finish the answer with buttons. Use it instead of a plain text when the person has to choose one of a few variants.',
  input,
});

/** `mistake`: what the model has to fix, so that the person never sees a choice with a variant missing. */
export function readChoices(
  rawInput: unknown,
): { answer: AssistantAnswer } | { mistake: string } {
  const parsed = input.safeParse(rawInput);
  if (!parsed.success)
    return { mistake: 'Нужны text, choices и clarifies по схеме.' };
  const { text, choices, clarifies } = parsed.data;
  if (
    new Set(choices).size !== choices.length ||
    choices.some((choice) => choice.length > CHOICE_LENGTH)
  )
    return {
      mistake: `Кнопки должны отличаться и быть не длиннее ${CHOICE_LENGTH} символов. Одинаковых клиентов различайте по дню последнего визита.`,
    };
  if (choices.length > MAX_CHOICES)
    return {
      mistake: `Кнопок не больше ${MAX_CHOICES}: оставьте самые подходящие, а в тексте скажите, что можно написать другое.`,
    };
  return { answer: { text, choices, clarifies } };
}
