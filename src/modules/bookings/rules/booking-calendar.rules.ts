import { BookingCalendarEvent } from '../interfaces/booking-calendar-event.interface.js';

const MAX_LINE_OCTETS = 75;
const encoder = new TextEncoder();

/** A TEXT value of RFC 5545: backslash, semicolon, comma and line breaks escaped. */
function text(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** UTC date-time of RFC 5545, `20261213T100000Z`. */
function utc(value: Date): string {
  return value.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** Folds a content line at 75 octets without splitting a UTF-8 character. */
function fold(line: string): string {
  const parts: string[] = [];
  let current = '';
  let octets = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    // Continuation lines start with a space, which counts toward their 75 octets.
    const limit = parts.length === 0 ? MAX_LINE_OCTETS : MAX_LINE_OCTETS - 1;
    if (octets + size > limit) {
      parts.push(current);
      current = '';
      octets = 0;
    }
    current += char;
    octets += size;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

/** The booking as an iCalendar file: one event the guest adds to any calendar app. */
export function bookingCalendarFile(event: BookingCalendarEvent, now: Date): string {
  const description = [
    event.services.join(', '),
    event.phone ? `Телефон салона: ${event.phone}` : null,
    `Ваша запись: ${event.url}`,
  ].filter((line): line is string => line !== null);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Klendo//Booking//RU',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${event.bookingId}@klendo`,
    `DTSTAMP:${utc(now)}`,
    `SEQUENCE:${Math.floor(event.updatedAt.getTime() / 1000)}`,
    `DTSTART:${utc(event.startAt)}`,
    `DTEND:${utc(event.endAt)}`,
    `SUMMARY:${text(`${event.salon}: ${event.services.join(', ')}`)}`,
    ...(event.address ? [`LOCATION:${text(event.address)}`] : []),
    `DESCRIPTION:${text(description.join('\n'))}`,
    `URL:${event.url}`,
    `STATUS:${event.cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}
