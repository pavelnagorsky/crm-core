import { BookingStatus, StaffKind } from '@prisma/client';
import {
  PERSON_TERM_FORMS,
  RESOURCE_TERM_FORMS,
} from '../../../location/terms/constants/term-forms.constants.js';
import { ClientChangeWay } from '../../../bookings/enums/client-change-way.enum.js';
import { BookingMessageKind } from '../enums/booking-message-kind.enum.js';
import { VisitMessageKind } from '../interfaces/visit-message-kind.type.js';
import { VisitScreenFacts } from '../interfaces/visit-screen-facts.interface.js';
import { VISIT_MESSAGE_RULES } from '../constants/visit-message-rules.constants.js';
import { visitScreen } from './visit-screen.js';

const NOW = new Date('2026-12-25T09:00:00Z');
const MAP = 'https://yandex.ru/maps/?pt=1,2&z=16&l=map';

const facts = (over: Partial<VisitScreenFacts> = {}): VisitScreenFacts => ({
  bookingId: 'b1',
  status: BookingStatus.CONFIRMED,
  startAt: new Date('2027-01-02T15:30:00Z'),
  endAt: new Date('2027-01-02T17:00:00Z'),
  timezone: 'Europe/Minsk',
  terms: {
    person: PERSON_TERM_FORMS.MASTER,
    resource: RESOURCE_TERM_FORMS.TABLE,
  },
  items: [
    {
      serviceTitle: 'Маникюр',
      stage: 0,
      staffKind: StaffKind.PERSON,
      staffName: 'Ольга',
      people: 1,
      serviceDuration: 90,
      hourly: false,
    },
  ],
  address: 'ул. Немига, 5',
  changeWay: ClientChangeWay.SELF,
  canBeLate: false,
  mapUrl: MAP,
  previousStartAt: null,
  remindsDayBefore: false,
  reason: null,
  ...over,
});

const screen = (
  kind: VisitMessageKind,
  over: Partial<VisitScreenFacts> = {},
  now = NOW,
) => visitScreen(kind, facts(over), now);
const labels = (kind: VisitMessageKind, over?: Partial<VisitScreenFacts>) =>
  screen(kind, over).buttons.map((row) => row.map(({ label }) => label));

const WHEN = 'Суббота, 2 января · 18:30-20:00';
const WAITS = 'Салон ещё подтвердит запись, и я сообщу.';

describe('visitScreen', () => {
  it('BOOKED: the whole visit, and the reminder only when it will come', () => {
    expect(
      screen(BookingMessageKind.BOOKED, { remindsDayBefore: true }),
    ).toMatchObject({
      tone: 'good',
      title: 'Вы записаны',
      when: WHEN,
      lines: ['Маникюр, мастер Ольга'],
      notes: ['ул. Немига, 5', 'Напомню за день.'],
    });
    expect(screen(BookingMessageKind.BOOKED).notes).toEqual(['ул. Немига, 5']);
    expect(labels(BookingMessageKind.BOOKED)).toEqual([
      ['Перенести', 'Отменить'],
      ['Как добраться'],
    ]);
  });

  it('REQUESTED: the salon has not answered yet', () => {
    expect(
      screen(BookingMessageKind.REQUESTED, { status: BookingStatus.PENDING }),
    ).toMatchObject({
      tone: 'wait',
      title: 'Заявка отправлена',
      lines: ['Маникюр, мастер Ольга', 'Салон подтвердит её, и я сообщу.'],
    });
  });

  it('asks the salon when the client cannot change the visit, with its phone', () => {
    const late = { changeWay: ClientChangeWay.ASK, phone: '+375 17 200-00-00' };
    for (const kind of [
      BookingMessageKind.CONFIRMED,
      BookingMessageKind.REMINDER,
      BookingMessageKind.STAFF_MOVED,
    ] as const) {
      expect(labels(kind, { ...late, mapUrl: null }), kind).toEqual([
        ['Попросить перенести'],
        ['Попросить отменить'],
      ]);
      expect(screen(kind, late).notes, kind).toContain('+375 17 200-00-00');
    }
  });

  it('has «Опаздываю» above the rest when the visit is near', () => {
    expect(
      labels(BookingMessageKind.REMINDER, { canBeLate: true, mapUrl: null }),
    ).toEqual([['Опаздываю'], ['Перенести', 'Отменить']]);
  });

  it('offers no change of a visit that is over, and no map without a place', () => {
    expect(
      labels(BookingMessageKind.BOOKED, { changeWay: null, mapUrl: null }),
    ).toEqual([]);
    expect(labels(BookingMessageKind.REMINDER, { changeWay: null })).toEqual([
      ['Как добраться'],
    ]);
  });

  it.each([
    ['2027-01-02T05:00:00Z', 'Сегодня ждём вас'],
    ['2027-01-01T05:00:00Z', 'Завтра ждём вас'],
    ['2026-12-31T05:00:00Z', 'Через 2 дня ждём вас'],
    ['2026-12-28T05:00:00Z', 'Через 5 дней ждём вас'],
  ])('REMINDER at %s: %s', (now, title) => {
    expect(screen(BookingMessageKind.REMINDER, {}, new Date(now)).title).toBe(
      title,
    );
  });

  it('tells of a request that it still waits, in everything the salon says of it', () => {
    for (const kind of [
      BookingMessageKind.STAFF_BOOKED,
      BookingMessageKind.STAFF_MOVED,
      BookingMessageKind.REMINDER,
      BookingMessageKind.LINKED,
      BookingMessageKind.WAITLIST_ENROLLED,
    ] as const) {
      expect(
        screen(kind, { status: BookingStatus.PENDING }).lines,
        kind,
      ).toContain(WAITS);
      expect(screen(kind).lines, kind).not.toContain(WAITS);
    }
  });

  it('STAFF_MOVED: what was and what is; without the old time only what is', () => {
    expect(
      screen(BookingMessageKind.STAFF_MOVED, {
        previousStartAt: new Date('2027-01-01T11:00:00Z'),
      }),
    ).toMatchObject({
      title: 'Салон перенёс запись',
      lines: [
        'Было: пятница, 1 января, 14:00',
        'Стало: суббота, 2 января, 18:30',
        'Маникюр, мастер Ольга',
      ],
    });
    expect(screen(BookingMessageKind.STAFF_MOVED).lines[0]).toBe(
      'Стало: суббота, 2 января, 18:30',
    );
  });

  it('a refusal and a cancellation offer another time or a person', () => {
    const cancelled = {
      status: BookingStatus.CANCELLED,
      changeWay: null,
      reason: 'Тренер заболел',
    };
    expect(screen(BookingMessageKind.REQUEST_DECLINED, cancelled).title).toBe(
      'Салон не смог принять заявку',
    );
    expect(screen(BookingMessageKind.STAFF_CANCELLED, cancelled)).toMatchObject(
      {
        tone: 'bad',
        title: 'Салон отменил запись',
        lines: ['Суббота, 2 января, 18:30.', 'Маникюр, мастер Ольга'],
      },
    );
    expect(
      screen(BookingMessageKind.SESSION_CANCELLED, cancelled).lines,
    ).toContain('Тренер заболел');
    for (const kind of [
      BookingMessageKind.REQUEST_DECLINED,
      BookingMessageKind.STAFF_CANCELLED,
      BookingMessageKind.SESSION_CANCELLED,
    ] as const)
      expect(labels(kind, cancelled), kind).toEqual([
        ['Выбрать другое время'],
        ['Администратор'],
      ]);
  });

  it('SESSION_STAFF_CHANGED names who leads the session now', () => {
    expect(screen(BookingMessageKind.SESSION_STAFF_CHANGED).title).toBe(
      'Теперь занятие ведёт Ольга',
    );
    const [line] = facts().items;
    expect(
      screen(BookingMessageKind.SESSION_STAFF_CHANGED, {
        items: [line, { ...line, staffName: 'Анна' }],
      }).title,
    ).toBe('Теперь занятие ведут Ольга, Анна');
  });

  it('RESTORED: the card of a confirmed visit', () => {
    const { title: _title, ...confirmed } = screen(
      BookingMessageKind.CONFIRMED,
    );
    expect(screen(BookingMessageKind.RESTORED)).toEqual({
      title: 'Запись снова в силе',
      ...confirmed,
    });
  });

  it('every message has a title and no em dash', () => {
    for (const kind of Object.keys(VISIT_MESSAGE_RULES) as VisitMessageKind[]) {
      const made = screen(kind);
      expect(made.title, kind).toBeTruthy();
      expect(JSON.stringify(made), kind).not.toMatch(/—|undefined|null null/);
    }
  });
});
