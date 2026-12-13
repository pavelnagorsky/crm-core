import { BookingCalendarEvent } from '../interfaces/booking-calendar-event.interface.js';
import { bookingCalendarFile } from './booking-calendar.rules.js';

const event: BookingCalendarEvent = {
  bookingId: 'b1',
  startAt: new Date('2026-12-20T10:00:00.000Z'),
  endAt: new Date('2026-12-20T11:30:00.000Z'),
  updatedAt: new Date('2026-12-13T08:00:00.500Z'),
  cancelled: false,
  salon: 'Локон',
  services: ['Стрижка', 'Укладка'],
  address: 'Минск, ул. Ленина, 5',
  phone: '+375291112233',
  url: 'https://klendo.by/v/Ab3dE7k',
};
const now = new Date('2026-12-13T09:15:00Z');

function lines(file: string): string[] {
  return file.replace(/\r\n /g, '').split('\r\n');
}

describe('bookingCalendarFile', () => {
  it('is one event in UTC that a calendar updates on import by UID and SEQUENCE', () => {
    const file = bookingCalendarFile(event, now);
    expect(file.endsWith('\r\n')).toBe(true);
    expect(lines(file)).toEqual(
      expect.arrayContaining([
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'UID:b1@klendo',
        'DTSTAMP:20261213T091500Z',
        `SEQUENCE:${Math.floor(event.updatedAt.getTime() / 1000)}`,
        'DTSTART:20261220T100000Z',
        'DTEND:20261220T113000Z',
        'SUMMARY:Локон: Стрижка\\, Укладка',
        'LOCATION:Минск\\, ул. Ленина\\, 5',
        'URL:https://klendo.by/v/Ab3dE7k',
        'STATUS:CONFIRMED',
        'END:VCALENDAR',
      ]),
    );
    expect(lines(file)).toContain(
      'DESCRIPTION:Стрижка\\, Укладка\\nТелефон салона: +375291112233\\nВаша запись: https://klendo.by/v/Ab3dE7k',
    );
  });

  it('escapes backslashes, semicolons and line breaks', () => {
    const file = bookingCalendarFile(
      { ...event, salon: 'A\\B;C', services: ['X\nY'] },
      now,
    );
    expect(lines(file)).toContain('SUMMARY:A\\\\B\;C: X\\nY');
  });

  it('folds lines at 75 octets without splitting a character', () => {
    const file = bookingCalendarFile(
      { ...event, services: ['Окрашивание в несколько тонов с уходом'.repeat(3)] },
      now,
    );
    const encoder = new TextEncoder();
    for (const line of file.split('\r\n'))
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    expect(file).not.toContain('�');
    expect(lines(file)).toContain(
      `SUMMARY:Локон: ${'Окрашивание в несколько тонов с уходом'.repeat(3)}`,
    );
  });

  it('marks a cancelled booking and leaves out what the location has not filled in', () => {
    const file = bookingCalendarFile(
      { ...event, cancelled: true, address: null, phone: null },
      now,
    );
    expect(lines(file)).toContain('STATUS:CANCELLED');
    expect(file).not.toContain('LOCATION:');
    expect(file).not.toContain('Телефон');
  });
});
