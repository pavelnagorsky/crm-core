import type { TrafficSource } from '@prisma/client';
import { ClientBotChoice } from '../interfaces/client-bot-choice.interface.js';
import { ClientButton } from '../interfaces/client-button.type.js';
import { ClientPress } from '../interfaces/client-press.type.js';
import { ClientScreen } from '../interfaces/client-screen.interface.js';
import { TextSpan } from '../interfaces/text-span.interface.js';

const EMPTY: ClientScreen = {
  tone: null,
  title: null,
  when: null,
  lines: [],
  photoUrl: null,
  notes: [],
  author: null,
  buttons: [],
  keyboard: null,
};

export function clientScreen(parts: Partial<ClientScreen>): ClientScreen {
  return { ...EMPTY, ...parts };
}

export function pressButton(
  label: string,
  press: ClientPress,
  style: ClientButton['style'] = null,
): ClientButton {
  return { label, style, press };
}

/** Numbered buttons of a message; the number of a choice does not depend on its row. */
export function choiceRows(
  messageId: string,
  choices: readonly ClientBotChoice[],
): ClientButton[][] {
  const rows: ClientButton[][] = [];
  choices.forEach(({ label, style, row }, index) => {
    const button = pressButton(
      label,
      { do: 'choice', id: messageId, index },
      style,
    );
    if (row && row === choices[index - 1]?.row) rows.at(-1)!.push(button);
    else rows.push([button]);
  });
  return rows;
}

export function urlButton(
  label: string,
  url: string,
  style: ClientButton['style'] = null,
): ClientButton {
  return { label, style, url };
}

/** How a page opened from the bot tells where the person came from: read back by `classifyTraffic`. */
const TELEGRAM_MARKS = ['telegram', 'bot'] as const;
const SOURCE_MARKS: Partial<
  Record<TrafficSource, readonly [source: string, medium: string]>
> = {
  INSTAGRAM: ['instagram', 'social'],
  VK: ['vk', 'social'],
  WHATSAPP: ['whatsapp', 'social'],
  TIKTOK: ['tiktok', 'social'],
  FACEBOOK: ['facebook', 'social'],
  YANDEX_MAPS: ['yandex_maps', 'maps'],
  TWO_GIS: ['2gis', 'maps'],
  GOOGLE_MAPS: ['google_maps', 'maps'],
  MAILING: ['newsletter', 'email'],
  OFFLINE: ['flyer', 'offline'],
};

/** The booking page opened from the chat: the visit is of Telegram, not a direct one. */
export function pageButton(
  label: string,
  pageUrl: string,
  style: ClientButton['style'] = null,
): ClientButton {
  return urlButton(label, marked(pageUrl, TELEGRAM_MARKS), style);
}

/** The same where Telegram takes no buttons: next to the one that shares a phone. */
export function pageSpan(text: string, pageUrl: string): TextSpan {
  return { text, url: marked(pageUrl, TELEGRAM_MARKS) };
}

export function opensPage({ buttons, lines }: ClientScreen): boolean {
  return buttons.flat().some(isPageLink) || spansOf(lines).some(isPageLink);
}

/** Where the page finds the code of the chat it was opened from. */
const CHAT_CODE = 'chat';

/**
 * The person came to the bot by a link placed somewhere: the page counts the visit to that place. `chatCode` brings the
 * booking made there back to the chat.
 */
export function pagesFrom(
  screen: ClientScreen,
  source: TrafficSource | null,
  chatCode: string | null,
): ClientScreen {
  const marks = (source && SOURCE_MARKS[source]) ?? TELEGRAM_MARKS;
  const opened = <T extends object>(link: T): T =>
    isPageLink(link)
      ? { ...link, url: marked(link.url, marks, chatCode) }
      : link;
  return {
    ...screen,
    lines: screen.lines.map((line) =>
      typeof line === 'string' ? line : line.map(opened),
    ),
    buttons: screen.buttons.map((row) => row.map(opened)),
  };
}

function marked(
  pageUrl: string,
  [source, medium]: readonly [string, string],
  chatCode: string | null = null,
): string {
  const url = new URL(pageUrl);
  url.searchParams.set('utm_source', source);
  url.searchParams.set('utm_medium', medium);
  if (chatCode) url.searchParams.set(CHAT_CODE, chatCode);
  return url.toString();
}

function isPageLink<T extends object>(link: T): link is T & { url: string } {
  return (
    'url' in link &&
    typeof link.url === 'string' &&
    new URL(link.url).searchParams.get('utm_medium') === TELEGRAM_MARKS[1]
  );
}

function spansOf(lines: ClientScreen['lines']): TextSpan[] {
  return lines.flatMap((line) => (typeof line === 'string' ? [] : line));
}

export function lineText(line: string | TextSpan[]): string {
  return typeof line === 'string'
    ? line
    : line.map(({ text }) => text).join('');
}

/** What the client saw, for the conversation in the cabinet: without buttons. */
export function screenText({
  title,
  when,
  lines,
  notes,
}: ClientScreen): string {
  return [title, when, ...lines.map(lineText), ...notes]
    .filter(Boolean)
    .join('\n');
}
