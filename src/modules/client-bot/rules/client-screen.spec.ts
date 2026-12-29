import { TrafficSource } from '../../booking-traffic/enums/traffic-source.enum.js';
import { classifyTraffic } from '../../booking-traffic/rules/traffic-classify.rules.js';
import {
  clientScreen,
  pageButton,
  opensPage,
  pageSpan,
  pagesFrom,
  pressButton,
  urlButton,
} from './client-screen.js';

const PAGE = 'https://klendo.by/b/lokon/';
const admin = pressButton('Администратор', { do: 'admin' });
const map = urlButton('На карте', 'https://yandex.by/maps');
const screen = clientScreen({
  lines: ['Запишитесь'],
  buttons: [[pageButton('Записаться', PAGE)], [map], [admin]],
});

/** What the page would count the visit to. */
function countedTo(source: TrafficSource | null): TrafficSource {
  const [[button]] = pagesFrom(screen, source, null).buttons;
  const { searchParams, pathname } = new URL('url' in button ? button.url : '');
  expect(pathname).toBe('/b/lokon/');
  return classifyTraffic(
    {
      utmSource: searchParams.get('utm_source')!,
      utmMedium: searchParams.get('utm_medium')!,
    },
    ['klendo.by'],
  ).source;
}

describe('a page opened from the bot', () => {
  it('counts as Telegram when the link said nothing', () => {
    expect(countedTo(null)).toBe(TrafficSource.TELEGRAM);
  });

  it.each([
    TrafficSource.INSTAGRAM,
    TrafficSource.VK,
    TrafficSource.TELEGRAM,
    TrafficSource.WHATSAPP,
    TrafficSource.TIKTOK,
    TrafficSource.FACEBOOK,
    TrafficSource.YANDEX_MAPS,
    TrafficSource.TWO_GIS,
    TrafficSource.GOOGLE_MAPS,
    TrafficSource.MAILING,
    TrafficSource.OFFLINE,
  ])('counts as the place of the link: %s', (source) => {
    expect(countedTo(source)).toBe(source);
  });

  it('carries the code of the chat, and only the page does', () => {
    const { buttons } = pagesFrom(screen, null, 'abc');
    const [[page], ...rest] = buttons;
    expect('url' in page && page.url).toContain('chat=abc');
    expect(rest).toEqual([[map], [admin]]);
  });

  it('marks a page in the text too: Telegram takes no buttons beside the one of the phone', () => {
    const asks = clientScreen({
      lines: ['Номер', [{ text: 'или ' }, pageSpan('на странице', PAGE)]],
      keyboard: 'phone',
    });
    expect(opensPage(asks)).toBe(true);
    const [, spans] = pagesFrom(asks, null, 'abc').lines;
    expect(spans).toEqual([
      { text: 'или ' },
      { text: 'на странице', url: expect.stringContaining('chat=abc') },
    ]);
    expect(opensPage(clientScreen({ lines: ['Номер'] }))).toBe(false);
  });

  it('leaves the other buttons as they are', () => {
    const { buttons } = pagesFrom(screen, TrafficSource.INSTAGRAM, null);
    expect(buttons.slice(1)).toEqual([[map], [admin]]);
  });
});
