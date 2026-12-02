import { SmsTextValues } from '../interfaces/sms-text-values.interface.js';
import {
  renderSmsText,
  smsAddress,
  smsDateTime,
  smsStaff,
  smsTextVariables,
} from './sms-text.rules.js';

const VALUES: SmsTextValues = {
  salon: 'Лотос',
  date: '05.12',
  time: '09:30',
  clientName: 'Анна',
  staff: 'Ольга, Ирина',
  address: 'Минск, ул. Ленина, 1',
  locationPhone: '+375291112233',
  link: 'klendo.by/v/Ab3dE7k',
};

describe('renderSmsText', () => {
  it('substitutes every variable', () => {
    expect(
      renderSmsText(
        '{salon}: {clientName}, ждём {date} в {time}. {staff}. {address}, {locationPhone} {link}',
        VALUES,
      ),
    ).toBe(
      'Лотос: Анна, ждём 05.12 в 09:30. Ольга, Ирина. Минск, ул. Ленина, 1, +375291112233 klendo.by/v/Ab3dE7k',
    );
  });

  it('repeats a variable and leaves unknown braces as written', () => {
    expect(renderSmsText('{salon} {salon} {x} {', VALUES)).toBe(
      'Лотос Лотос {x} {',
    );
  });

  it('does not read inherited properties', () => {
    expect(renderSmsText('{toString}', VALUES)).toBe('{toString}');
  });
});

it('smsTextVariables lists the placeholders', () => {
  expect(smsTextVariables('{salon} {date} {bad} {}')).toEqual([
    'salon',
    'date',
    'bad',
    '',
  ]);
});

it('smsDateTime reads the location zone', () => {
  expect(smsDateTime(new Date('2026-12-04T21:30:00Z'), 'Europe/Minsk')).toEqual({
    date: '05.12',
    time: '00:30',
  });
});

it('smsAddress joins what is set', () => {
  expect(smsAddress('Минск', 'ул. Ленина, 1')).toBe('Минск, ул. Ленина, 1');
  expect(smsAddress(null, 'ул. Ленина, 1')).toBe('ул. Ленина, 1');
  expect(smsAddress(null, null)).toBe('');
});

it('smsStaff lists each name once', () => {
  expect(smsStaff(['Ольга', ' Ирина ', 'Ольга', ''])).toBe('Ольга, Ирина');
});
