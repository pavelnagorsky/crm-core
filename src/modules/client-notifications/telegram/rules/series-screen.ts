import { SmsMessageKind } from '@prisma/client';
import { calendarDayText, dayText } from '../../../../shared/time/date-text.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import type { ClientScreen } from '../../../client-bot/interfaces/client-screen.interface.js';
import {
  clientScreen,
  pressButton,
} from '../../../client-bot/rules/client-screen.js';
import { TermForms } from '../../../location/terms/interfaces/term-forms.interface.js';
import { SeriesNotice } from '../../interfaces/series-notice.interface.js';
import { seriesDaysLong } from '../../rules/series-schedule.rules.js';
import { capitalize, yearAround } from './booking-card.js';
import { insteadButtons } from './visit-screen.js';

/** The words of a message about a whole series of group sessions. */
export function seriesScreen(
  notice: SeriesNotice,
  { timezone, person }: { timezone: string; person: TermForms },
  now: Date,
): ClientScreen {
  const from = `с ${dayText(notice.fromStartAt, timezone, yearAround(notice.fromStartAt, now))}`;
  const till = notice.endsOn
    ? ` по ${calendarDayText(notice.endsOn, timezone, yearAround(TimeUtils.dateOnly(notice.endsOn), now))}`
    : '';
  const when = capitalize(
    `${seriesDaysLong(notice.weekdays)} в ${notice.time}, ${from}${till}`,
  );
  const lines = [`${notice.serviceTitle}, ${person.nom} ${notice.staffName}`];

  switch (notice.kind) {
    case SmsMessageKind.SERIES_ENROLLED:
      return clientScreen({
        tone: 'good',
        title: 'Вы записаны на занятия',
        when,
        lines,
        buttons: [[pressButton('Мои записи', { do: 'bookings' })]],
      });
    case SmsMessageKind.SERIES_CHANGED:
      return clientScreen({
        tone: 'wait',
        title: 'Расписание занятий изменилось',
        when,
        lines,
        buttons: [[pressButton('Мои записи', { do: 'bookings' })]],
      });
    case SmsMessageKind.SERIES_ENDED:
      return clientScreen({
        tone: 'bad',
        title: 'Салон отменил занятия',
        lines: [
          `${capitalize(from)} занятий «${notice.serviceTitle}» не будет.`,
          ...(notice.reason?.trim() ? [notice.reason.trim()] : []),
        ],
        buttons: insteadButtons(),
      });
    case SmsMessageKind.SERIES_LEFT:
      return clientScreen({
        title: 'Вы больше не записаны на занятия',
        lines: [`«${notice.serviceTitle}», ${from}`],
        buttons: [[pressButton('Записаться снова', { do: 'book' })]],
      });
  }
}
