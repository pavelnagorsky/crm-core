import { AssistantRequest } from '@prisma/client';
import { AnswerRecord } from '../interfaces/answer-record.interface.js';

/**
 * «Ещё», «покажи ещё 5», «а остальных?», «ещё клиентов», «дальше». Not a new question: «ещё раз», «ещё завтра»,
 * «следующий клиент», «остальные мастера».
 */
const MORE =
  /^(?:(?:а|и|ну|да)[,\s]+)?(?:(?:покажи(?:те)?|показать|давай(?:те)?)\s+)?(?:(?:вс[её]х?\s+)?(?:ещ[её]|остальны[ехм]|следующи[ех])(?:\s+\d+)?(?:\s+(?:клиент(?:ов|ы|ок|ки)|запис(?:ей|и)|отзыв(?:ов|ы)))?|дальше)[\s.!?]*$/iu;

export const asksMore = (text: string): boolean => MORE.test(text.trim());

/** Ids the list the person goes on with has already shown: back to the question that began it. */
export function shownBefore(
  history: readonly Pick<AssistantRequest, 'text' | 'records'>[],
): Set<string> {
  const shown = new Set<string>();
  for (const { text, records } of [...history].reverse()) {
    for (const { id } of (records ?? []) as unknown as AnswerRecord[])
      shown.add(id);
    if (!asksMore(text ?? '')) break;
  }
  return shown;
}

/** A line of a booking names its client too, and another booking of that client is new. */
const ownId = (line: string) =>
  (/booking_id=([\w-]+)/.exec(line) ?? /client_id=([\w-]+)/.exec(line))?.[1];

/** The answer of a tool without the lines the person has seen: «ещё» never repeats them. */
export function withoutShown(text: string, shown: ReadonlySet<string>): string {
  if (!shown.size) return text;
  const lines = text.split('\n');
  const left = lines.filter((line) => !shown.has(ownId(line) ?? ''));
  const hidden = lines.length - left.length;
  return hidden
    ? `${left.join('\n')}\nЧеловек просит ещё, поэтому убраны строки, которые он уже видел: ${hidden}. Не называй их снова. Не осталось новых - возьми следующую страницу; если её нет, скажи, что это все.`
    : text;
}
