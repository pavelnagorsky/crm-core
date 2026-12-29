import { StaffKind } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  PERSON_TERM_FORMS,
  RESOURCE_TERM_FORMS,
} from '../../location/terms/constants/term-forms.constants.js';
import { card, NOW, place, visit } from '../testing/fixtures.js';
import { busyText, goneText, otherText } from './performer-words.js';
import { timesAnswer, visitCardScreen } from './visit-screens.js';

const abonement = { name: 'Маникюр 5', left: 3 };
const labels = (over: Parameters<typeof card>[0]) =>
  visitCardScreen(card(over), NOW)
    .buttons.flat()
    .map(({ label }) => label);

describe('visitCardScreen', () => {
  it('offers to pay without the abonement only when there is a choice', () => {
    expect(labels({ abonement })).toContain('Без абонемента');
    expect(labels({ abonement, canSkipAbonement: false })).not.toContain(
      'Без абонемента',
    );
  });
});

describe('timesAnswer', () => {
  it('keeps the day of a class: another time is looked for near it', () => {
    const { choices } = timesAnswer(
      {
        place: place(),
        performer: StaffKind.PERSON,
        request: visit(),
        day: {
          date: '2027-01-02',
          times: [
            {
              time: '09:00',
              price: '20.00',
              staffIds: ['olga'],
              staffNames: ['Ольга'],
              session: { id: 'class', seatsLeft: 1 },
            },
          ],
          hasMore: false,
          others: { earlier: null, next: [], later: null },
        },
        wish: {},
        services: 'Йога, 1 ч.',
        lead: 'Свободно:',
      },
      NOW,
    );
    expect(choices?.[0].value).toMatchObject({
      request: { sessionId: 'class', startAt: '2027-01-02T09:00:00' },
    });
  });
});

describe('words for who does the visit', () => {
  const rooms = place({
    terms: {
      person: PERSON_TERM_FORMS.TRAINER,
      resource: RESOURCE_TERM_FORMS.ROOM,
    },
  });

  it('takes the words of the location', () => {
    expect(goneText(rooms, StaffKind.PERSON)).toBe(
      'Этот тренер сейчас не принимает',
    );
    expect(goneText(rooms, StaffKind.RESOURCE)).toBe(
      'Эта комната сейчас недоступна',
    );
    expect(otherText(rooms, StaffKind.RESOURCE)).toBe('Другая комната');
    expect(busyText(rooms, StaffKind.RESOURCE)).toBe(
      'У этой комнаты свободного времени нет.',
    );
  });
});
