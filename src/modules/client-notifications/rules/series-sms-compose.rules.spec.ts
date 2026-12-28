import { SmsMessageKind, SmsProviderKind } from '@prisma/client';
import { SMS_DEFAULT_TEXTS } from '../constants/sms-default-texts.js';
import { SeriesNotice } from '../interfaces/series-notice.interface.js';
import { SmsSeriesKind } from '../interfaces/sms-series-kind.interface.js';
import { composeSeriesSms } from './series-sms-compose.rules.js';

const LINK = 'klendo.by/b/studio';

function text(
  kind: SmsSeriesKind,
  overrides: Partial<SeriesNotice> = {},
  link = LINK,
): string {
  return composeSeriesSms({
    notice: {
      seriesId: 'g1',
      kind,
      locationId: 'l1',
      serviceTitle: 'Хатха-йога',
      staffName: 'Анна Соколова',
      weekdays: [4],
      time: '19:00',
      fromStartAt: new Date('2026-12-17T16:00:00Z'),
      endsOn: null,
      reason: null,
      ...overrides,
    },
    client: {
      id: 'c1',
      firstName: 'Вера',
      lastName: 'Ткач',
      phone: '+375291112233',
      email: null,
    },
    phone: '+375291112233',
    template: SMS_DEFAULT_TEXTS[kind],
    salon: 'Студия',
    timezone: 'Europe/Minsk',
    link,
    provider: Object.values(SmsProviderKind)[0],
    sender: null,
    sendAt: new Date(),
  }).text;
}

describe('composeSeriesSms', () => {
  it('enrolled: the days, the time and the term in the zone of the location', () => {
    expect(text(SmsMessageKind.SERIES_ENROLLED)).toBe(
      'Студия: вы записаны на «Хатха-йога» по четвергам в 19:00, с 17.12',
    );
    expect(
      text(SmsMessageKind.SERIES_ENROLLED, {
        weekdays: [2, 4],
        endsOn: '2027-03-04',
      }),
    ).toBe(
      'Студия: вы записаны на «Хатха-йога» вт, чт в 19:00, с 17.12 по 04.03',
    );
  });

  it('changed: who leads it now', () => {
    expect(text(SmsMessageKind.SERIES_CHANGED)).toBe(
      'Студия: «Хатха-йога» теперь по четвергам в 19:00, с 17.12. Ведёт Анна Соколова',
    );
  });

  it('ended: with and without a reason, never the last day of the series', () => {
    const endsOn = '2027-03-04';
    expect(
      text(SmsMessageKind.SERIES_ENDED, { reason: 'Тренер уезжает', endsOn }),
    ).toBe(
      `Студия: с 17.12 нет занятий «Хатха-йога». Тренер уезжает. Запись: ${LINK}`,
    );
    expect(text(SmsMessageKind.SERIES_ENDED, { endsOn })).toBe(
      `Студия: с 17.12 нет занятий «Хатха-йога». Запись: ${LINK}`,
    );
  });

  it('no booking page: the words that lead to the link go too', () => {
    expect(text(SmsMessageKind.SERIES_LEFT, {}, '')).toBe(
      'Студия: с 17.12 вы больше не записаны на «Хатха-йога».',
    );
    expect(text(SmsMessageKind.SERIES_ENDED, {}, '')).toBe(
      'Студия: с 17.12 нет занятий «Хатха-йога».',
    );
  });
});
