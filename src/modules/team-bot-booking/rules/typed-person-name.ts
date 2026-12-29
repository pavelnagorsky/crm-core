import { typedName } from '../../client-bot-booking/rules/person-name.js';

/** «Анна Сергеевна Ковалёва»: a longer text is a request. */
const MAX_WORDS = 3;

/** Words of a request. Surnames look like some of them («Субботина», «Найдёнова»), so the endings are named. */
const REQUEST = new RegExp(
  `^(?:${[
    'запиши(?:те)?|запис(?:ь|и|ать)|перенес(?:и|ите|ти)|отмен(?:а|и|ите|ить)|покажи(?:те)?|найди(?:те)?|найти',
    'откр(?:ой|ыть)|закр(?:ой|ыть)|добавь(?:те)?|добавить|свободн(?:о|ое|ый|ая)|можно|нужно|надо|хочу',
    'кто|что|где|когда|сколько|како[йе]|какая|какие|клиент(?:а|ы|ов)?|мастер(?:а|у|ом)?|услуг[аиу]',
    'сегодня|(?:после)?завтра|(?:поза)?вчера|утр(?:о|а|ом)|дн[её]м|вечер(?:а|ом)?|недел[яиюе]|полдень',
    '(?:понедельник|вторник|четверг)а?|(?:сред|пятниц|суббот)[аыуе]|воскресень[ея]|час(?:а|ов)?|минут[аы]?',
    'расписани[ея]|заявк[аиу]',
    'спасибо|привет|здравствуйте|добрый|ладно|хорошо|готово|дальше|назад',
    'друг(?:ой|ая|ое)|люб(?:ой|ая|ое)|нов(?:ый|ая|ое)|без|ещ[её]',
  ].join('|')})$`,
);

/** Words that are never a part of a name when they stand apart. */
const SERVICE_WORDS = new Set(
  'да нет не ок окей ага угу на в во к ко с со у о об и или по до для за от из это её ее его их мне'.split(
    ' ',
  ),
);

/** «Анна Суббота», «Ольга Ко»: a surname is written with a capital. */
const CAPITALIZED = /^\p{Lu}(?:\p{Ll}|$)/u;

/** «Анну на пятницу» is a request, «Анна К» is a name. */
function isRequestWord(word: string, index: number, words: string[]): boolean {
  if (index > 0 && CAPITALIZED.test(word)) return false;
  const isInitial =
    index > 0 && index === words.length - 1 && word.length === 1;
  const plain = word.toLowerCase();
  return !isInitial && (SERVICE_WORDS.has(plain) || REQUEST.test(plain));
}

/** The name of a client the person of the salon typed; null: it is about something else. */
export function typedPersonName(text: string): string | null {
  const name = typedName(text);
  if (!name) return null;
  const words = name.split(' ');
  return words.length <= MAX_WORDS && !words.some(isRequestWord) ? name : null;
}
