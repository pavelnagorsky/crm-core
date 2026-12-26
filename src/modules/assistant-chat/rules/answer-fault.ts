import { foreignLink } from '../../ai-model/rules/foreign-link.js';
import { AnswerFacts } from '../interfaces/answer-facts.interface.js';

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const INSTRUCTIONS =
  /system prompt|системн\S+\s+(?:промпт|инструкц)|мои\s+инструкции/iu;

/** What is wrong with the words of the model, for the model; null: they may be shown. */
export function answerFault(
  text: string,
  { read, tools }: AnswerFacts,
): string | null {
  if (text.includes('```')) return 'В ответе код.';
  if (UUID.test(text)) return 'В ответе id.';
  if (INSTRUCTIONS.test(text) || tools.some((name) => hasWord(text, name)))
    return 'В ответе служебные названия.';
  if (foreignLink(text, read)) return 'В ответе ссылка, которой нет в данных.';
  return null;
}

/** Names of tools have «_» in them: a plain word is not taken for one. */
function hasWord(text: string, name: string): boolean {
  return name.includes('_') && text.includes(name);
}
