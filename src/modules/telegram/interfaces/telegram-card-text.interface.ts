/** Words of a notification or a booking; the bell and the bot show the same ones. */
export interface TelegramCardText {
  /** good - fine, wait - needs a decision, bad - cancelled or failed, check - a question. */
  tone: 'good' | 'wait' | 'bad' | 'check';
  title: string;
  /** Who or what: «Анна К.», «Гель-лак, тон 14». */
  subject: string | null;
  when: string | null;
  /** «Было» and «Станет». */
  changes: { label: string; value: string }[];
  lines: string[];
  /** What the client wrote. */
  quote: string | null;
  /** «Центр · 4 визита, последний 12 ноября». */
  place: string | null;
}
