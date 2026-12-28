import { StaffKind } from '@prisma/client';
import {
  PERSON_TERM_FORMS,
  RESOURCE_TERM_FORMS,
} from '../../../location/terms/constants/term-forms.constants.js';
import { BookingCardFacts } from '../interfaces/booking-card-facts.interface.js';
import { bookingCard, visitMoment } from './booking-card.js';

const TIMEZONE = 'Europe/Minsk';
const NOW = new Date('2026-12-25T09:00:00Z');

const item = (over: Partial<BookingCardFacts['items'][number]> = {}) => ({
  serviceTitle: 'Маникюр с покрытием',
  stage: 0,
  staffKind: StaffKind.PERSON,
  staffName: 'Ольга',
  people: 1,
  serviceDuration: 90,
  hourly: false,
  ...over,
});

const facts = (over: Partial<BookingCardFacts> = {}): BookingCardFacts => ({
  startAt: new Date('2027-01-02T15:30:00Z'),
  endAt: new Date('2027-01-02T17:00:00Z'),
  timezone: TIMEZONE,
  terms: {
    person: PERSON_TERM_FORMS.MASTER,
    resource: RESOURCE_TERM_FORMS.TABLE,
  },
  items: [item()],
  ...over,
});

describe('bookingCard', () => {
  it('shows the visit as the approved screen', () => {
    expect(
      bookingCard(
        facts({ byAbonement: true, address: 'ул. Немига, 5', phone: '' }),
        new Date('2027-01-01T00:00:00Z'),
      ),
    ).toEqual({
      when: 'Завтра, 2 января · 18:30-20:00',
      lines: ['Маникюр с покрытием, мастер Ольга', 'По абонементу'],
      notes: ['ул. Немига, 5'],
    });
  });

  it('names the weekday of a later day, and the year only of a far one', () => {
    expect(bookingCard(facts(), NOW).when).toBe(
      'Суббота, 2 января · 18:30-20:00',
    );
    expect(
      visitMoment(facts().startAt, TIMEZONE, new Date('2026-02-01T09:00:00Z')),
    ).toBe('суббота, 2 января 2027, 18:30');
    expect(visitMoment(facts().startAt, TIMEZONE, NOW)).toBe(
      'суббота, 2 января, 18:30',
    );
  });

  it('counts days by the calendar of the location', () => {
    expect(bookingCard(facts(), new Date('2027-01-01T22:30:00Z')).when).toBe(
      'Сегодня, 2 января · 18:30-20:00',
    );
  });

  it('gives every service its masters and places', () => {
    const { lines } = bookingCard(
      facts({
        items: [
          item(),
          item({ staffName: 'Ирина' }),
          item({
            stage: 1,
            serviceTitle: 'Пул',
            staffKind: StaffKind.RESOURCE,
            staffName: 'Стол 3',
            hourly: true,
            serviceDuration: 120,
          }),
        ],
        price: '45 BYN',
      }),
      NOW,
    );
    expect(lines).toEqual([
      'Маникюр с покрытием · 2 человека, мастера Ольга, Ирина',
      'Пул · 2 ч, Стол 3',
      '45 BYN',
    ]);
  });
});
