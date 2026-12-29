import { ToolRecord } from '../../assistant-tools/interfaces/tool-record.interface.js';
import { textStart } from '../../../shared/utils/text-start.js';
import { AnswerRecord } from '../interfaces/answer-record.interface.js';

/** Kept for «ещё»; the chat shows the first few. */
const KEPT = 20;
const LABEL_LENGTH = 48;

/** «Анна», «Ольга»: the endings below are added to what is left. */
const LAST_VOWELS = /[аеиоуыэюяйь]+$/u;
/** Of a declined name: «Анны», «Анной», «Марии», «Ковалёвой», «Чёрного». */
const ENDING =
  /^[аеиь]?(?:[аеиоуыюяйь]|о[йюм]|е[йюм]|ь[юя]|[ыи][ймх]|[ое]го|[ое]му|ая|яя|ую|юю)?$/u;

const WORD = /[\p{L}\p{N}]+/gu;

interface Word {
  text: string;
  start: number;
  line: number;
}

interface Named {
  record: ToolRecord;
  at: number;
}

type BookingRecord = Extract<ToolRecord, { kind: 'booking' }>;

interface NamedBooking extends Named {
  record: BookingRecord;
  /** With the last name, not only the first one. */
  isWhole: boolean;
}

/**
 * Bookings and clients the answer names, in its order. A booking needs its time on the line and the name, a client the
 * whole name: a first name alone may be of a colleague. A client whose booking is there needs no button of their own.
 */
export function answerRecords(
  answer: string,
  read: readonly ToolRecord[],
): AnswerRecord[] {
  const lines = answer.split('\n');
  const words = wordsOf(lines);
  const bookings = new Map<string, NamedBooking>();
  const clients = new Map<string, Named>();
  for (const record of read) {
    const names = [...record.name.matchAll(WORD)].map(([name]) => name);
    if (record.kind === 'booking') {
      const at = words.find(
        (word) =>
          isName(word, names[0]) && hasTime(lines[word.line], record.time),
      )?.start;
      if (at !== undefined) {
        const isWhole = words.some(
          ({ line }, index) =>
            hasTime(lines[line], record.time) &&
            isGroup(names, words.slice(index, index + names.length)),
        );
        bookings.set(record.id, { record, at, isWhole });
        continue;
      }
    }
    const at = placeOf(names, words);
    if (at !== undefined) {
      const id = record.kind === 'booking' ? record.clientId : record.id;
      if (!id) continue;
      clients.set(id, {
        record:
          record.kind === 'client'
            ? record
            : { kind: 'client', id, name: record.name },
        at,
      });
    }
  }
  const visits = ofNamedDays(withoutNamesakes([...bookings.values()]), answer);
  const visitors = new Set(visits.map(({ record }) => record.clientId));
  const withDay = new Set(visits.map(({ record }) => record.day)).size > 1;
  const shown = [
    ...visits,
    ...[...clients.values()].filter(({ record }) => !visitors.has(record.id)),
  ]
    .sort((a, b) => a.at - b.at)
    .slice(0, KEPT)
    .map(({ record }) => record);
  const isNamesake = ({ id, name }: ToolRecord) =>
    shown.some((other) => other.id !== id && other.name === name);
  return shown.map((record) => ({
    kind: record.kind,
    id: record.id,
    label: textStart(
      labelOf(record, withDay, isNamesake(record)),
      LABEL_LENGTH,
    ).trim(),
  }));
}

function labelOf(
  record: ToolRecord,
  withDay: boolean,
  isNamesake: boolean,
): string {
  if (record.kind === 'booking')
    return `${withDay ? `${record.day}, ` : ''}${record.time} ${record.name}`;
  return isNamesake && record.lastVisit
    ? `${record.name}, ${record.lastVisit}`
    : record.name;
}

/** Two Annas at 14:00: the last name in the answer tells which one it is about. */
const withoutNamesakes = (visits: readonly NamedBooking[]) =>
  visits.filter(
    ({ record, at, isWhole }) =>
      isWhole ||
      !visits.some(
        (other) =>
          other.isWhole && other.at === at && other.record.time === record.time,
      ),
  );

/** The same client at the same hour of several days: the days the answer names decide. */
function ofNamedDays<T extends { record: BookingRecord }>(
  visits: T[],
  answer: string,
): T[] {
  const isNamed = ({ record }: T) =>
    new RegExp(`(?<!\\d)${record.day}`, 'u').test(answer);
  return visits.filter(
    (visit) =>
      isNamed(visit) ||
      !visits.some(
        (other) =>
          other.record.name === visit.record.name &&
          other.record.time === visit.record.time &&
          isNamed(other),
      ),
  );
}

function wordsOf(lines: readonly string[]): Word[] {
  let before = 0;
  return lines.flatMap((line, index) => {
    const start = before;
    before += line.length + 1;
    return [...line.matchAll(WORD)].map((match) => ({
      text: match[0],
      start: start + match.index,
      line: index,
    }));
  });
}

/** Where the whole name stands, its words side by side in any order. */
function placeOf(
  names: readonly string[],
  words: readonly Word[],
): number | undefined {
  if (!names.length) return undefined;
  for (let index = 0; index + names.length <= words.length; index++) {
    const group = words.slice(index, index + names.length);
    if (isGroup(names, group)) return group[0].start;
  }
  return undefined;
}

const isGroup = (names: readonly string[], group: readonly Word[]) =>
  group.length === names.length &&
  group[0]?.line === group.at(-1)?.line &&
  names.every((name) => group.some((word) => isName(word, name)));

function isName({ text }: Word, name: string | undefined): boolean {
  if (!name || text.charAt(0) !== text.charAt(0).toUpperCase()) return false;
  const said = plain(text);
  const full = plain(name);
  if (said === full) return true;
  const stem = full.replace(LAST_VOWELS, '');
  return (
    stem.length > 1 &&
    said.startsWith(stem) &&
    ENDING.test(said.slice(stem.length))
  );
}

const plain = (text: string) => text.toLowerCase().replaceAll('ё', 'е');

const hasTime = (line: string, time: string) =>
  new RegExp(`(?<!\\d)${time}(?!\\d)`).test(line);
