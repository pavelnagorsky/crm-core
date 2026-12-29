import { ReadyText } from '../interfaces/ready-text.interface.js';

/** Telegram copies no more than that with a button. */
const COPY_LIMIT = 256;
/** A shorter quote is a name or a word, not a message. */
const MIN_LENGTH = 20;

/**
 * «Готовый текст: «...»», «Можно написать так: «...»» or the quote alone. Another title is of somebody's words: «Отзыв
 * Анны: «...»» stays in the answer.
 */
const TITLED =
  /^(?:(?=[^«»\n]*(?:текст|сообщени|приглашени|напис|отправ))[^«»\n]{1,60}:\s*)?[*_>\s]*(«[\s\S]+»)[*_.\s]*$/iu;

/**
 * The message for a client in a paragraph of its own goes apart, for the button that copies it. A longer one stays in the
 * answer: it is copied by hand.
 */
export function splitReadyText(answer: string): {
  markdown: string;
  copy: ReadyText | null;
} {
  const whole = { markdown: answer, copy: null };
  const paragraphs = answer.trim().split(/\n\s*\n/);
  const at = paragraphs.findLastIndex((paragraph) => TITLED.test(paragraph));
  const quote = TITLED.exec(paragraphs[at] ?? '')?.[1];
  if (!quote || !isOneQuote(quote)) return whole;
  paragraphs.splice(at, 1);
  const text = quote.slice(1, -1).trim();
  if (text.length < MIN_LENGTH || text.length > COPY_LIMIT) return whole;
  return {
    markdown: paragraphs.join('\n\n') || 'Готовый текст:',
    copy: { label: 'Скопировать текст', text },
  };
}

/** «A» и «B» also starts and ends with a quote mark. */
function isOneQuote(text: string): boolean {
  let depth = 0;
  for (const [index, char] of [...text].entries()) {
    if (char === '«') depth++;
    if (char === '»') depth--;
    if (!depth && index < [...text].length - 1) return false;
  }
  return depth === 0;
}
