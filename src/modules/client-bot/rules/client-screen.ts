import type { TrafficSource } from '@prisma/client';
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

export function opensPage({ buttons }: ClientScreen): boolean {
  return buttons.flat().some(isPageButton);
}

/** The person came to the bot by a link placed somewhere: the page counts the visit to that place. */
export function pagesFrom(
  screen: ClientScreen,
  source: TrafficSource | null,
): ClientScreen {
  const marks = source && SOURCE_MARKS[source];
  if (!marks) return screen;
  return {
    ...screen,
    buttons: screen.buttons.map((row) =>
      row.map((button) =>
        isPageButton(button)
          ? { ...button, url: marked(button.url, marks) }
          : button,
      ),
    ),
  };
}

function marked(
  pageUrl: string,
  [source, medium]: readonly [string, string],
): string {
  const url = new URL(pageUrl);
  url.searchParams.set('utm_source', source);
  url.searchParams.set('utm_medium', medium);
  return url.toString();
}

function isPageButton(
  button: ClientButton,
): button is Extract<ClientButton, { url: string }> {
  return (
    'url' in button &&
    new URL(button.url).searchParams.get('utm_medium') === TELEGRAM_MARKS[1]
  );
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
