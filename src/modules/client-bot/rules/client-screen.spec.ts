import { TrafficSource } from '../../booking-traffic/enums/traffic-source.enum.js';
import { classifyTraffic } from '../../booking-traffic/rules/traffic-classify.rules.js';
import {
  clientScreen,
  pageButton,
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
  const [[button]] = pagesFrom(screen, source).buttons;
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

  it('leaves the other buttons as they are', () => {
    const { buttons } = pagesFrom(screen, TrafficSource.INSTAGRAM);
    expect(buttons.slice(1)).toEqual([[map], [admin]]);
  });
});
