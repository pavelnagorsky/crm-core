import { PersonTerm, Prisma, ResourceTerm, StaffKind } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { locationTerms } from '../../location/terms/rules/location-terms.rules.js';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';
import { bookingEmailData } from './booking-email.rules.js';

const item = (staffName: string, staffKind: StaffKind) => ({
  staffId: staffName,
  serviceTitle: 'Аренда',
  stage: 0,
  staffName,
  staffKind,
  people: 1,
  serviceDuration: 60,
  hourly: false,
  customPrice: null,
  chargedPrice: new Prisma.Decimal(40),
});

function booking(items: NoticeBooking['items']): NoticeBooking {
  return {
    id: 'b1',
    locationId: 'l1',
    clientFirstName: 'Анна',
    clientLastName: 'Петрова',
    startAt: new Date('2026-12-06T10:00:00Z'),
    endAt: new Date('2026-12-06T11:00:00Z'),
    items,
  } as NoticeBooking;
}

describe('bookingEmailData', () => {
  const terms = locationTerms({
    businessType: null,
    personTerm: PersonTerm.MASTER,
    resourceTerm: ResourceTerm.TABLE,
  });

  it('labels people and resources apart', () => {
    const data = bookingEmailData(
      booking([
        item('Ольга', StaffKind.PERSON),
        item('Пул 3', StaffKind.RESOURCE),
      ]),
      'anna@example.com',
      'Europe/Minsk',
      terms,
    );
    expect(data.performers).toEqual([
      { label: 'Мастер', names: 'Ольга' },
      { label: 'Стол', names: 'Пул 3' },
    ]);
    expect(data.personNames).toBe('Ольга');
  });

  it('has no person for a booking only on a resource', () => {
    const data = bookingEmailData(
      booking([item('Пул 3', StaffKind.RESOURCE)]),
      'anna@example.com',
      'Europe/Minsk',
      terms,
    );
    expect(data.performers).toEqual([{ label: 'Стол', names: 'Пул 3' }]);
    expect(data.personNames).toBe('');
  });

  it('names several tables and the length of an hourly line', () => {
    const table = {
      ...item('Стол 1', StaffKind.RESOURCE),
      serviceTitle: 'Пул',
      serviceDuration: 120,
      hourly: true,
    };
    const data = bookingEmailData(
      booking([table, { ...table, staffName: 'Стол 2' }]),
      'anna@example.com',
      'Europe/Minsk',
      terms,
    );
    expect(data.serviceTitle).toBe('Пул · 2 ч · 2 стола');
  });
});
