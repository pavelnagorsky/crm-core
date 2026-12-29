/** A question, or a request to write something: «Напишите имя и телефон». */
const ASKS =
  /\?|(?:напишите|уточните|укажите|назовите|пришлите|выберите|скажите)(?![а-яё])/iu;

/** A ready message for a client has questions of its own. */
const QUOTED = /«[^»]*»/gu;

/**
 * The next words of the person are most likely the answer to it. The question is not always the last sentence: «На какой
 * день? Можно завтра или в пятницу.», so the whole last paragraph is looked at.
 */
export const asksBack = (text: string): boolean =>
  ASKS.test(
    (
      text
        .trim()
        .split(/\n\s*\n/)
        .at(-1) ?? ''
    ).replace(QUOTED, ''),
  );

/** The answer begins with a question: a detail is missing and nothing has been told yet. */
export const onlyAsks = (text: string): boolean =>
  !/\n\s*\n|\n\s*[-|]/.test(text.trim()) &&
  ASKS.test(
    /^[^.!?\n]*[.!?]?/.exec(text.trim().replace(QUOTED, ''))?.[0] ?? '',
  );

/** «Что дальше?» and nothing else: the person would be left without the answer they asked for. */
export const saysNothing = (text: string): boolean =>
  /^(?:(?:и|а|ну)\s+)?что\s+(?:[а-яё]+\s+){0,2}дальше\s*\?$/iu.test(
    text.replace(/[*_]/g, '').trim(),
  );

/**
 * The model often writes the answer itself and gives the buttons only a short line. Both are for the person; the same
 * words are not said twice.
 */
export function withSaidBefore(said: string, text: string): string {
  const before = said.trim();
  if (!before || text.includes(before)) return text;
  if (before.includes(text)) return before;
  return `${before}\n\n${text}`;
}
