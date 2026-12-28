import { SmsMessageKind } from '@prisma/client';
import { PERSON_TERM_FORMS } from '../../../location/terms/constants/term-forms.constants.js';
import { SeriesNotice } from '../../interfaces/series-notice.interface.js';
import { seriesScreen } from './series-screen.js';

const screen = (over: Partial<SeriesNotice>) =>
  seriesScreen(
    {
      kind: SmsMessageKind.SERIES_ENROLLED,
      seriesId: 'g1',
      locationId: 'l1',
      serviceTitle: 'Хатха-йога',
      staffName: 'Анна',
      weekdays: [1, 4],
      time: '19:00',
      fromStartAt: new Date('2027-01-07T16:00:00Z'),
      endsOn: null,
      reason: null,
      ...over,
    },
    { timezone: 'Europe/Minsk', person: PERSON_TERM_FORMS.TRAINER },
    new Date('2026-12-25T09:00:00Z'),
  );

describe('seriesScreen', () => {
  it('names the days, the time and the dates once', () => {
    const { title, when, lines } = screen({ endsOn: '2027-02-25' });
    expect(title).toBe('Вы записаны на занятия');
    expect(when).toBe(
      'По понедельникам и четвергам в 19:00, с 7 января по 25 февраля',
    );
    expect(lines).toEqual(['Хатха-йога, тренер Анна']);
  });

  it('an ended series: from which day, and why', () => {
    expect(
      screen({ kind: SmsMessageKind.SERIES_ENDED, reason: ' Ремонт зала ' }),
    ).toMatchObject({
      tone: 'bad',
      title: 'Салон отменил занятия',
      lines: ['С 7 января занятий «Хатха-йога» не будет.', 'Ремонт зала'],
    });
  });

  it.each([
    [SmsMessageKind.SERIES_CHANGED, 'Расписание занятий изменилось'],
    [SmsMessageKind.SERIES_LEFT, 'Вы больше не записаны на занятия'],
  ] as const)('%s', (kind, title) => {
    expect(screen({ kind }).title).toBe(title);
  });
});
