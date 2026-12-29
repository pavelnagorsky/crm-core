import { describe, expect, it } from 'vitest';
import { ClientChangeWay } from '../../bookings/enums/client-change-way.enum.js';
import { screenText } from '../../client-bot/rules/client-screen.js';
import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { booking, NOW, place } from '../testing/fixtures.js';
import { changeRefusal } from './change-refusal.js';
import {
  moveQuestion,
  ownVisitScreen,
  refusedChangeScreen,
} from './own-visit-screens.js';

const visit = {
  booking: booking(),
  place: place(),
  changeWay: ClientChangeWay.SELF,
  canBeLate: false,
};

describe('own visits', () => {
  it('shows an upcoming visit with its buttons', () => {
    const screen = ownVisitScreen(visit, NOW);
    expect(screenText(screen)).toMatchInlineSnapshot(`
      "Суббота, 2 января · 18:30-20:00
      Маникюр, мастер Ольга
      Подтверждена · Центр, ул. Немига, 5"
    `);
    expect(screen.buttons.flat().map(({ label }) => label)).toEqual([
      'Перенести',
      'Отменить',
    ]);
  });

  it('has no buttons for a visit that is over', () => {
    const over = {
      ...visit,
      booking: booking({ status: 'CANCELLED' }),
      changeWay: null,
    };
    expect(ownVisitScreen(over, NOW).buttons).toEqual([]);
  });

  it('asks about a move, with the price only when it changes', () => {
    const to = { startAt: '2027-01-03T14:30:00', sessionId: null };
    expect(
      screenText(
        moveQuestion(visit, { ...to, total: '45.00' }, true, NOW, false).screen,
      ),
    ).toMatchInlineSnapshot(`
      "Перенести запись?
      Было: суббота, 2 января, 18:30
      Станет: воскресенье, 3 января, 14:30
      45 BYN
      После переноса запись снова ждёт подтверждения салона."
    `);
    expect(
      moveQuestion(visit, { ...to, total: '50.00' }, false, NOW, false).screen
        .lines,
    ).toContain('Цена: было 45\u00a0BYN, станет 50\u00a0BYN');
  });

  it.each([
    [180, 'До визита меньше 3 часов.'],
    [60, 'До визита меньше 1 часа.'],
    [1440, 'До визита меньше 24 часов.'],
    [2880, 'До визита меньше 2 дней.'],
    [90, 'До визита меньше 90 минут.'],
    [21 * 60, 'До визита меньше 21 часа.'],
  ])('names the notice of %i minutes', (minutes, text) => {
    expect(
      screenText(
        refusedChangeScreen(ChangeRefusal.LATE, 'move', visit, minutes),
      ),
    ).toContain(text);
  });
});

it('passes the wish on when only the salon may change the visit', () => {
  const screen = refusedChangeScreen(
    ChangeRefusal.SALON_ONLY,
    'cancel',
    visit,
    0,
  );
  expect(screen.buttons).toEqual([
    [expect.objectContaining({ label: 'Попросить отменить' })],
  ]);
  expect(screen.notes).toEqual(['+375 17 200-00-00']);
});

describe('changeRefusal', () => {
  const policy = { clientChangesEnabled: true, clientChangeNoticeMinutes: 180 };
  const soon = new Date('2027-01-02T14:00:00Z');

  it.each([
    ['free to change', booking(), policy, NOW, null],
    ['too late', booking(), policy, soon, ChangeRefusal.LATE],
    [
      'only the salon',
      booking(),
      { ...policy, clientChangesEnabled: false },
      NOW,
      ChangeRefusal.SALON_ONLY,
    ],
    [
      'cancelled',
      booking({ status: 'CANCELLED' }),
      policy,
      NOW,
      ChangeRefusal.OVER,
    ],
    [
      'begun',
      booking(),
      policy,
      new Date('2027-01-02T15:30:00Z'),
      ChangeRefusal.OVER,
    ],
  ])('%s', (_, visit, rules, now, expected) => {
    expect(changeRefusal(visit, rules, now)).toBe(expected);
  });
});
