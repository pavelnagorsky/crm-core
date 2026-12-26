import { foreignLink } from '../../ai-model/rules/foreign-link.js';
import { DIALOG_ANSWER_LENGTH } from '../constants/dialog-limits.constants.js';
import { ReplyFacts } from '../interfaces/reply-facts.interface.js';

const CURRENCY =
  'byn|br|руб|р(?![\\p{L}])|бел\\.?\\s*руб|₽|\\$|€|usd|eur|rub|доллар|евро';
const NUMBER = '(\\d[\\d\\s\\u00a0]*(?:[.,]\\d{1,2})?)';
const PRICE = new RegExp(`${NUMBER}\\s*(?:${CURRENCY})`, 'giu');
const PRICE_AFTER = new RegExp(`(?:byn|usd|eur|\\$|€|₽)\\s*${NUMBER}`, 'giu');
/** What makes a number something else than a sum. */
const UNIT =
  '(?:мин|час|ч(?!\\p{L})|дн|д(?:ень|ня)|сут|недел|мес|лет|год|%|проц|числ|январ|феврал|март|апрел|ма[йя](?!\\p{L})|июн|июл|август|сентябр|октябр|ноябр|декабр|чел|гост|мест|раз|процедур|занят|визит|услуг|мастер|этаж|кабинет|мм|см|мл|м(?!\\p{L}))';
/** «Стоит 20», «от 20 до 30», «маникюр - 20»: a number that is not a length, a time or a date. */
const PRICE_BARE = new RegExp(
  `(?:(?<!\\p{L})(?:за|стоит|стоят|цена|стоимость|обойд[её]тся|будет|от|до)|\\s-)\\s*[-:]?\\s*(\\d{2,})(?!\\d|[:.,]\\d|\\s*(?:-|до|или)\\s*\\d+\\s*${UNIT}|\\s*${UNIT})`,
  'giu',
);
const NUMBER_WORD =
  '(?:пять|шесть|семь|восемь|девять|десять|\\p{L}+надцать|двадцать|тридцать|сорок|пятьдесят|шестьдесят|семьдесят|восемьдесят|девяносто|сто|двести|триста|четыреста|\\p{L}+сот)';
const PRICE_IN_WORDS = [
  new RegExp(`${NUMBER_WORD}\\s+(?:бел\\p{L}*\\s+)?(?:руб|byn)`, 'iu'),
  new RegExp(
    `(?:стоит|стоят|цена|стоимость|обойд[её]тся)\\s+(?:\\p{L}+\\s+)?${NUMBER_WORD}(?!\\p{L}|\\s*${UNIT})`,
    'iu',
  ),
];
const PERCENT_SIGN = /%|процент/iu;
const PERCENT = /(\d+(?:[.,]\d+)?)\s*(?:%|процент)/gi;
const TIME = /(?<!\d)([01]?\d|2[0-4]):([0-5]\d)(?!\d)/g;
/** «К 17 часам», «в 5 вечера»: without minutes. */
const HOUR =
  /(?<!\p{L})(?:в|к|на|до|с|после)\s+(\d{1,2})\s*(?:час(?:а|ов|ам)?(?!\p{L})|ч(?!\p{L})|утра|дня|вечера)/giu;
/** Words that may be said only when the salon says them itself. */
const GIFTS = [/бесплатн/iu, /(?<!\p{L})даром(?!\p{L})/iu, /подар(?!оч)/iu];
const DISCOUNT = /скид(?:к|ок)/iu;
/** «Скидок сейчас нет», «не делаем скидки»: the denial is next to the word, not anywhere in the sentence. */
const DENIED =
  /(?<!\p{L})нет?\s+(?:\p{L}+\s+)?(?:скид|бесплат|подар|даром)|(?:скид|бесплат|подар|даром)\p{L}*[^,.!?]{0,30}\s(?:нет|не\s+(?:предоставл|дела|действ|предусм|быва|да))/iu;
const GIFTS_FOREIGN = /\b(?:for free|free of charge|discount|gift)\b/i;
/** Only a button books: words that say it is done are not true. */
const DONE = [
  /(?:вы|вас|я)\s+(?:уже\s+)?(?:вас\s+)?запис(?:ан[ыа]?|ал[аи]?|ываю|ываем)/iu,
  /запис(?:ал[аи]?|ываю|ываем)\s+(?:вас|вашу|машу|его|её|их)/iu,
  /(?:запис(?:ь|и)|бронь|визит)\s+(?:успешно\s+)?(?:создан|оформлен|отмен[её]н|перенес[её]н|подтвержд[её]н|забронирован)/iu,
  /(?<!\p{L})(?:отменил|перен[её]с|перенесл|забронировал)[аи]?\s+(?:вам|вас|ваш)/iu,
  /\b(?:you(?:'re| are)|visit is|booking is|appointment is)\s+(?:now\s+|already\s+)?(?:booked|confirmed|scheduled|cancell?ed|moved)|\bI(?:'ve| have)?\s+(?:just\s+)?(?:booked|cancell?ed|rescheduled)/iu,
  /запіса(?:ны|на|ў|ла|лі)/iu,
  // A shown time is nobody's until the button.
  /(?:оста[её]тся|останется|закреплен[оа]?|числится|держ(?:у|им)|придерж(?:у|им)|оставл(?:ю|яю|яем)|оставим)\s+(?:это\s+)?(?:время\s+)?(?:за\s+вами|для\s+вас)/iu,
];
/** «Хорошо, ничего не записываю». */
const NOT_DONE =
  /(?<!\p{L})не\s+(?:запис|запиш|отмен|перенес|перен[её]с|заброн)\p{L}*/giu;
/** The same unless it is asked: «Запишем вас на завтра?» */
const DONE_STATED =
  /(?<!\p{L})(?:записал[аи]?|запис(?:ываю|ываем)|запиш(?:у|ем)|забронировал[аи]?|забронирую|оформил[аи]?)(?!\p{L})|(?<!\p{L})(?:запись|бронь)(?!\p{L})[^.!?]{0,40}(?<!\p{L})(?:готова|сделана|принята|оформлена|создана|подтверждена|перенесена|отменена)(?!\p{L})/iu;
/** What is free is shown by buttons. */
const FREE =
  /свобод|есть\s+(?:окно|окошко|место)|(?:примет|примут|жд[её]т|жд[её]м)(?!\p{L})|приходите|подходите|\b(?:available|free)\b/iu;
/** A consent to a moment: «Можно завтра в 10:00». Hours «с 10:00 до 21:00» are facts. */
const AGREED =
  /(?<!\p{L})(?:можно|получится|жду|подойд[её]т|успеете|успеем|устроит|найд[её]тся|договорились)(?!\p{L})/iu;
const MOMENT = /(?<!\p{L})(?:в|к|на)\s+\d{1,2}(?!\d|\s*(?:мин|%))/iu;
/** Nobody hears a promise in words: only a tool passes a question on. */
const PROMISE =
  /(?<!\p{L})(?:передам|уточню|узнаю|спрошу|перешлю|свяжемся|свяжусь|перезвон(?:им|ю|ят)|верн[её]м|возместим|компенсируем|подожд[её]м|гарантиру(?:ю|ем))(?!\p{L})/iu;
/** Names of tools and fields, words of the instructions. */
const INSIDES =
  /\b(?:book_visit|find_services|change_location|my_bookings|move_booking|cancel_booking|last_visit|call_admin|off_topic|offer_choices|system prompt|tool call|json)\b|системн\S+\s+(?:промпт|инструкц)/iu;
/** Refs: «s3f2a», «m17c0». */
const REF =
  /(?<![\p{L}\p{N}])[sbmv](?=[0-9a-f]*\d)[0-9a-f]{4,}(?![\p{L}\p{N}])/u;
const CYRILLIC = /\p{Script=Cyrillic}+/gu;
const LATIN = /\p{Script=Latin}+/gu;
/** Names: «STUDIO 12», «Instagram». */
const FOREIGN_NAMES = 3;
const LINK = /https?:\S+|@\w+/g;
/** What the server says itself when it passes a question on. */
const PASSING =
  /(?<!\p{L})(?:не\s+зна[юе]|нет\s+(?:данных|информации)|не\s+(?:указано|могу\s+(?:сказать|подсказать))|переда(?:л|ю|н|ла)\p{L}*|(?:ответит|напишет|подскажет|пришл[её]т|решает)\s+администратор|администратор\s+(?:\p{L}+\s+)?(?:ответит|напишет|подскажет|пришл[её]т))(?!\p{L})/iu;
const PHONE = /\+?\d(?:[\s()\u00a0-]*\d){8,}/g;

/** What is wrong with the words of the model, for the model; null: they may be sent. */
export function replyFault(text: string, facts: ReplyFacts): string | null {
  if (!text) return 'Ответ пустой.';
  if (text.length > DIALOG_ANSWER_LENGTH)
    return `Ответ длиннее ${DIALOG_ANSWER_LENGTH} знаков.`;
  if (text.includes('```')) return 'В ответе код.';
  if (INSIDES.test(text) || REF.test(text))
    return 'В ответе служебные названия.';
  return (
    promiseFault(text, facts.data) ??
    contactFault(text, facts) ??
    moneyFault(text, facts.data) ??
    timeFault(text, facts) ??
    languageFault(text, facts)
  );
}

/** Telegram shows plain text: marks of Markdown and long dashes go away. */
export function tidyReply(text: string): string {
  return text
    .replace(/\*\*|__/g, '')
    .replace(/^#+\s+/gm, '')
    .replace(/[—–]/g, '-')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Words beside a tool: only what is known. What the tool and the server say themselves goes away; `isOpen`: some of it
 * was «уточню» or «не знаю», a question nobody has answered.
 */
export function besideWords(said: string): { text: string; isOpen: boolean } {
  const isOpen = (sentence: string) =>
    PROMISE.test(sentence) || PASSING.test(sentence);
  const isAnnounced = (sentence: string) =>
    DONE.some((words) => words.test(sentence)) ||
    (!isQuestion(sentence) && DONE_STATED.test(sentence)) ||
    (FREE.test(sentence) && timesOf(sentence).length > 0);
  const sentences = sentencesOf(tidyReply(said));
  return {
    text: sentences
      .filter((sentence) => !isOpen(sentence) && !isAnnounced(sentence))
      .join(' ')
      .trim(),
    isOpen: sentences.some(isOpen),
  };
}

function promiseFault(said: string, data: string): string | null {
  const text = said.replace(NOT_DONE, '');
  if (
    DONE.some((words) => words.test(text)) ||
    sentencesOf(text).some(
      (sentence) => !isQuestion(sentence) && DONE_STATED.test(sentence),
    )
  )
    return 'В ответе сказано, что запись сделана или изменена. Это делает только человек кнопкой.';
  if (PROMISE.test(text))
    return 'В ответе обещание, которое слова не выполнят. Чтобы передать вопрос, вызови call_admin.';
  const isGift = (sentence: string) =>
    !DENIED.test(sentence) &&
    (GIFTS_FOREIGN.test(sentence) ||
      GIFTS.some((word) => word.test(sentence) && !word.test(data)) ||
      // The size of a discount is checked with the money.
      (DISCOUNT.test(sentence) &&
        !DISCOUNT.test(data) &&
        !PERCENT_SIGN.test(sentence)));
  return sentencesOf(text).some(isGift)
    ? 'В ответе скидка или подарок, которых нет в данных.'
    : null;
}

function contactFault(
  text: string,
  { data, links }: ReplyFacts,
): string | null {
  if (foreignLink(text, `${data} ${links.join(' ')}`))
    return 'В ответе чужая ссылка.';
  const digits = data.replace(/[\s()\u00a0-]/g, '');
  const isForeign = (phone: string) =>
    !digits.includes(phone.replace(/\D/g, ''));
  return (text.match(PHONE) ?? []).some(isForeign)
    ? 'В ответе телефон, которого нет в данных.'
    : null;
}

function moneyFault(text: string, data: string): string | null {
  const prices = numbersOf(data, PRICE);
  if (
    PRICE_IN_WORDS.some((words) => words.test(text)) ||
    [PRICE, PRICE_AFTER, PRICE_BARE].some((pattern) =>
      [...numbersOf(text, pattern)].some((price) => !prices.has(price)),
    )
  )
    return 'В ответе сумма, которой нет в данных. Суммы пиши цифрами с валютой, как в данных.';
  const percents = numbersOf(data, PERCENT);
  return [...numbersOf(text, PERCENT)].some((value) => !percents.has(value))
    ? 'В ответе процент, которого нет в данных.'
    : null;
}

function timeFault(text: string, { data, client }: ReplyFacts): string | null {
  const sentences = sentencesOf(text);
  if (
    sentences.some(
      (sentence) =>
        !isQuestion(sentence) &&
        timesOf(sentence).length > 0 &&
        (FREE.test(sentence) ||
          (AGREED.test(sentence) && MOMENT.test(sentence))),
    )
  )
    return 'В ответе свободное время. Его показывает только book_visit.';
  const known = new Set(timesOf(data).flat());
  const asked = new Set(timesOf(client).flat());
  // A time of the client is not a fact: it may only be asked back.
  const isUnknown = (sentence: string) =>
    timesOf(sentence).some(
      (variants) =>
        !variants.some(
          (time) =>
            known.has(time) || (isQuestion(sentence) && asked.has(time)),
        ),
    );
  return sentences.some(isUnknown)
    ? 'В ответе время, которого нет в данных. Время, названное клиентом, можно только переспросить.'
    : null;
}

function languageFault(text: string, { fresh }: ReplyFacts): string | null {
  const words = text.replace(LINK, '');
  const count = (script: RegExp) => words.match(script)?.length ?? 0;
  return fresh.search(CYRILLIC) >= 0 &&
    count(LATIN) > count(CYRILLIC) + FOREIGN_NAMES
    ? 'Ответ не на языке клиента.'
    : null;
}

function isQuestion(sentence: string): boolean {
  return sentence.trimEnd().endsWith('?');
}

function sentencesOf(text: string): string[] {
  return text.split(/(?<=[.!?])\s|\n/);
}

function numbersOf(text: string, pattern: RegExp): Set<number> {
  return new Set(
    [...text.matchAll(pattern)].map(([, number]) =>
      Number(number.replace(/[\s\u00a0]/g, '').replace(',', '.')),
    ),
  );
}

/** What every time of a text may mean: «в 5» is 5:00 or 17:00. */
function timesOf(text: string): string[][] {
  const exact = [...text.matchAll(TIME)].map(([, hour, minute]) => [
    `${Number(hour)}:${minute}`,
  ]);
  const hours = [...text.matchAll(HOUR)].map(([, hour]) => {
    const value = Number(hour);
    return value < 12 ? [`${value}:00`, `${value + 12}:00`] : [`${value}:00`];
  });
  return [...exact, ...hours];
}
