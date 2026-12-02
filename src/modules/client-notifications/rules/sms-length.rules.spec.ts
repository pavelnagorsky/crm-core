import { SmsMessageKind } from '@prisma/client';
import { SMS_DEFAULT_TEXTS } from '../constants/sms-default-texts.js';
import { SmsEncoding } from '../enums/sms-encoding.enum.js';
import { SmsTextProblem } from '../enums/sms-text-problem.enum.js';
import { SmsLengthContext } from '../interfaces/sms-length-context.interface.js';
import { smsLength, smsTextProblem, worstCaseText } from './sms-length.rules.js';

const CONTEXT: SmsLengthContext = {
  salon: 'Салон',
  address: 'Минск, ул. Ленина, 1',
  locationPhone: '+375291112233',
  longestStaff: 'Анна Иванова',
  link: 'klendo.by/v/Ab3dE7k',
};

describe('smsLength', () => {
  it('GSM-7: 160 in one SMS, then parts of 153', () => {
    expect(smsLength('a'.repeat(160))).toEqual({
      encoding: SmsEncoding.GSM7,
      length: 160,
      segments: 1,
    });
    expect(smsLength('a'.repeat(161)).segments).toBe(2);
    expect(smsLength('a'.repeat(306)).segments).toBe(2);
    expect(smsLength('a'.repeat(307)).segments).toBe(3);
  });

  it('UCS-2: 70 in one SMS, then parts of 67', () => {
    expect(smsLength('я'.repeat(70))).toEqual({
      encoding: SmsEncoding.UCS2,
      length: 70,
      segments: 1,
    });
    expect(smsLength('я'.repeat(71)).segments).toBe(2);
    expect(smsLength('я'.repeat(134)).segments).toBe(2);
    expect(smsLength('я'.repeat(135)).segments).toBe(3);
  });

  it('one Cyrillic letter makes the whole text UCS-2', () => {
    expect(smsLength('Salon: vy zapisany Ж').encoding).toBe(SmsEncoding.UCS2);
  });

  it('GSM extension characters take two septets', () => {
    expect(smsLength('a{b}€')).toEqual({
      encoding: SmsEncoding.GSM7,
      length: 8,
      segments: 1,
    });
  });

  it('an emoji takes two UCS-2 units', () => {
    expect(smsLength('😀').length).toBe(2);
  });
});

describe('worstCaseText', () => {
  it('takes real location values and the longest staff, reserves the client name', () => {
    expect(
      worstCaseText(
        '{salon} {address} {locationPhone} {staff} {clientName} {date} {time}',
        CONTEXT,
      ),
    ).toBe(
      `Салон Минск, ул. Ленина, 1 +375291112233 Анна Иванова ${'Ж'.repeat(20)} 00.00 00:00`,
    );
  });

  it('a missing address or phone is empty', () => {
    expect(
      worstCaseText('{address}|{locationPhone}', {
        ...CONTEXT,
        address: null,
        locationPhone: null,
      }),
    ).toBe('|');
  });
});

describe('smsTextProblem', () => {
  it('default texts fit one SMS with a name up to 30 characters, the reminder with its link up to 26, the review request up to 18', () => {
    const context = { ...CONTEXT, salon: 'Я'.repeat(30) };
    const withLink: string[] = [
      SmsMessageKind.REMINDER,
      SmsMessageKind.REVIEW_REQUEST,
    ];
    for (const [kind, text] of Object.entries(SMS_DEFAULT_TEXTS)) {
      expect(smsTextProblem(text, context)).toBeNull();
      if (!withLink.includes(kind))
        expect(smsLength(worstCaseText(text, context)).segments).toBe(1);
    }
    const reminder = SMS_DEFAULT_TEXTS[SmsMessageKind.REMINDER];
    expect(
      smsLength(worstCaseText(reminder, { ...CONTEXT, salon: 'Я'.repeat(26) })),
    ).toMatchObject({ length: 70, segments: 1 });
    const review = SMS_DEFAULT_TEXTS[SmsMessageKind.REVIEW_REQUEST];
    expect(
      smsLength(worstCaseText(review, { ...CONTEXT, salon: 'Я'.repeat(18) })),
    ).toMatchObject({ length: 70, segments: 1 });
  });

  it('{link} counts its exact length', () => {
    expect(worstCaseText('{link}', CONTEXT)).toBe('klendo.by/v/Ab3dE7k');
    const latin = { ...CONTEXT, salon: 'Salon' };
    // 19 + 287 = 306.
    expect(smsTextProblem(`{link}${'a'.repeat(287)}`, latin)).toBeNull();
    expect(smsTextProblem(`{link}${'a'.repeat(288)}`, latin)).toBe(
      SmsTextProblem.TOO_LONG,
    );
  });

  it('empty or blank', () => {
    expect(smsTextProblem('', CONTEXT)).toBe(SmsTextProblem.EMPTY);
    expect(smsTextProblem('   ', CONTEXT)).toBe(SmsTextProblem.EMPTY);
  });

  it('unknown variable', () => {
    expect(smsTextProblem('{salon}: {service}', CONTEXT)).toBe(
      SmsTextProblem.UNKNOWN_VARIABLE,
    );
    expect(smsTextProblem('{}', CONTEXT)).toBe(SmsTextProblem.UNKNOWN_VARIABLE);
  });

  it('UCS-2 up to 134 characters in the worst case', () => {
    // "Салон" (5) + 129 = 134.
    expect(smsTextProblem(`{salon}${'я'.repeat(129)}`, CONTEXT)).toBeNull();
    expect(smsTextProblem(`{salon}${'я'.repeat(130)}`, CONTEXT)).toBe(
      SmsTextProblem.TOO_LONG,
    );
  });

  it('GSM-7 up to 306 characters', () => {
    const latin = { ...CONTEXT, salon: 'Salon' };
    expect(smsTextProblem(`{salon}${'a'.repeat(301)}`, latin)).toBeNull();
    expect(smsTextProblem(`{salon}${'a'.repeat(302)}`, latin)).toBe(
      SmsTextProblem.TOO_LONG,
    );
  });

  it('a Latin text with the client name counts as Cyrillic', () => {
    const latin = { ...CONTEXT, salon: 'Salon' };
    // 140 Latin characters plus a 20-letter Cyrillic name exceed 134 in UCS-2.
    expect(smsTextProblem(`${'a'.repeat(140)}{clientName}`, latin)).toBe(
      SmsTextProblem.TOO_LONG,
    );
  });

  it('the longest staff name counts', () => {
    const text = `{staff}${'я'.repeat(120)}`;
    expect(smsTextProblem(text, { ...CONTEXT, longestStaff: 'Я'.repeat(14) })).toBeNull();
    expect(smsTextProblem(text, { ...CONTEXT, longestStaff: 'Я'.repeat(15) })).toBe(
      SmsTextProblem.TOO_LONG,
    );
  });
});
