import { SmsMessageKind } from '@prisma/client';
import {
  SMS_ABONEMENT_KINDS,
  SMS_BONUS_KINDS,
  SMS_CERTIFICATE_KINDS,
  SMS_DEFAULT_TEXTS,
  SMS_SERIES_KINDS,
  SMS_SESSION_KINDS,
} from '../constants/sms-default-texts.js';
import { SmsTextFamily } from '../enums/sms-text-family.enum.js';
import { SmsEncoding } from '../enums/sms-encoding.enum.js';
import { SmsTextProblem } from '../enums/sms-text-problem.enum.js';
import {
  MAILING_CAMPAIGN_DEFAULT_TEXT,
  MAILING_SCENARIO_DEFAULT_TEXTS,
} from '../../mailings/constants/mailing-default-texts.js';
import { SmsLengthContext } from '../interfaces/sms-length-context.interface.js';
import {
  smsLength,
  smsTextProblem,
  worstCaseAbonementText,
  worstCaseBonusText,
  worstCaseCertificateText,
  worstCaseMailingText,
  worstCaseText,
} from './sms-length.rules.js';

const CONTEXT: SmsLengthContext = {
  salon: 'Салон',
  address: 'Минск, ул. Ленина, 1',
  locationPhone: '+375291112233',
  longestStaff: 'Анна Иванова',
  link: 'klendo.by/v/Ab3dE7k',
  bookingPageLink: 'klendo.by/b/salon',
  certificateLink: 'https://klendo.by/c/Ab3dE7kLm2',
  currency: 'BYN',
};

/** The longest network address: a page slug and a location address of 48 characters each. */
const NETWORK_LINK = `klendo.by/b/${'s'.repeat(48)}/${'f'.repeat(48)}`;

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
  it('default texts fit one SMS with a name up to 30 characters, the reminder with its link up to 26, a new booking up to 20, the review request up to 18', () => {
    const context = { ...CONTEXT, salon: 'Я'.repeat(30) };
    const withLink: string[] = [
      SmsMessageKind.REMINDER,
      SmsMessageKind.REVIEW_REQUEST,
      SmsMessageKind.SELF_BOOKED,
      SmsMessageKind.STAFF_CREATED,
    ];
    for (const [kind, text] of Object.entries(SMS_DEFAULT_TEXTS)) {
      const certificate = SMS_CERTIFICATE_KINDS.some((item) => item === kind);
      const abonement = SMS_ABONEMENT_KINDS.some((item) => item === kind);
      const bonus = SMS_BONUS_KINDS.some((item) => item === kind);
      const session = SMS_SESSION_KINDS.some((item) => item === kind);
      const series = SMS_SERIES_KINDS.some((item) => item === kind);
      expect(
        smsTextProblem(
          text,
          context,
          certificate
            ? SmsTextFamily.CERTIFICATE
            : abonement
              ? SmsTextFamily.ABONEMENT
              : bonus
                ? SmsTextFamily.BONUS
                : session
                  ? SmsTextFamily.SESSION
                  : series
                    ? SmsTextFamily.SERIES
                    : SmsTextFamily.BOOKING,
        ),
      ).toBeNull();
      if (
        !withLink.includes(kind) &&
        !certificate &&
        !abonement &&
        !bonus &&
        !session &&
        !series
      )
        expect(smsLength(worstCaseText(text, context)).segments).toBe(1);
    }
    const reminder = SMS_DEFAULT_TEXTS[SmsMessageKind.REMINDER];
    expect(
      smsLength(worstCaseText(reminder, { ...CONTEXT, salon: 'Я'.repeat(26) })),
    ).toMatchObject({ length: 70, segments: 1 });
    for (const kind of [
      SmsMessageKind.SELF_BOOKED,
      SmsMessageKind.STAFF_CREATED,
    ])
      expect(
        smsLength(
          worstCaseText(SMS_DEFAULT_TEXTS[kind], {
            ...CONTEXT,
            salon: 'Я'.repeat(20),
          }),
        ),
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
    expect(
      smsTextProblem(text, { ...CONTEXT, longestStaff: 'Я'.repeat(14) }),
    ).toBeNull();
    expect(
      smsTextProblem(text, { ...CONTEXT, longestStaff: 'Я'.repeat(15) }),
    ).toBe(SmsTextProblem.TOO_LONG);
  });
});

describe('smsTextProblem for a certificate text', () => {
  const certificate = (template: string, context = CONTEXT) =>
    smsTextProblem(template, context, SmsTextFamily.CERTIFICATE);

  it('knows the certificate variables and not the booking ones', () => {
    expect(
      certificate('{salon} {amount} {balance} {validUntil} {code} {link}'),
    ).toBeNull();
    expect(certificate('{salon}: {date}')).toBe(
      SmsTextProblem.UNKNOWN_VARIABLE,
    );
    expect(
      smsTextProblem('{salon}: {code}', CONTEXT, SmsTextFamily.BOOKING),
    ).toBe(SmsTextProblem.UNKNOWN_VARIABLE);
  });

  it('counts the longest amount label (99 999,99) and the currency, the link at its real length', () => {
    expect(worstCaseCertificateText('{amount}|{balance}', CONTEXT)).toBe(
      '99 999,99 BYN|99 999,99 BYN',
    );
    expect(worstCaseCertificateText('{validUntil}|{code}', CONTEXT)).toBe(
      '00.00.0000|XXX-XXXX',
    );
    expect(worstCaseCertificateText('{link}', CONTEXT)).toBe(
      CONTEXT.certificateLink,
    );
  });

  it('the default texts of a 30-character salon fit the limit', () => {
    const context = { ...CONTEXT, salon: 'Я'.repeat(30) };
    for (const kind of SMS_CERTIFICATE_KINDS) {
      const text = SMS_DEFAULT_TEXTS[kind as keyof typeof SMS_DEFAULT_TEXTS];
      expect(certificate(text, context)).toBeNull();
    }
  });

  it('a long link leaves less room: the link of the text counts, not a placeholder', () => {
    const latin = { ...CONTEXT, salon: 'Salon' };
    const link = latin.certificateLink.length;
    // Latin text, GSM-7 up to 306: salon (5) + link + filler.
    const filler = 306 - 5 - link;
    expect(certificate('{salon}{link}' + 'a'.repeat(filler), latin)).toBeNull();
    expect(certificate('{salon}{link}' + 'a'.repeat(filler + 1), latin)).toBe(
      SmsTextProblem.TOO_LONG,
    );
  });
});

describe('smsTextProblem for a mailing text', () => {
  const mailingContext = { ...CONTEXT, link: 'klendo.by/r/Ab3dE7k' };
  const scenario = (template: string, context = mailingContext) =>
    smsTextProblem(template, context, SmsTextFamily.MAILING);
  const campaign = (template: string, context = mailingContext) =>
    smsTextProblem(template, context, SmsTextFamily.MAILING_CAMPAIGN);

  it('a scenario knows the visit variables, a one-off mailing does not', () => {
    expect(
      scenario('{clientName} {salon} {service} {staff} {link}'),
    ).toBeNull();
    expect(scenario('{clientName}: {date}')).toBe(
      SmsTextProblem.UNKNOWN_VARIABLE,
    );
    expect(campaign('{clientName}, {salon}: {link}')).toBeNull();
    expect(campaign('{clientName}: {service}')).toBe(
      SmsTextProblem.UNKNOWN_VARIABLE,
    );
    expect(campaign('{clientName}: {staff}')).toBe(
      SmsTextProblem.UNKNOWN_VARIABLE,
    );
  });

  it('counts the service at its reserve of 30, the longest staff and the link', () => {
    expect(
      worstCaseMailingText('{service}|{staff}|{link}', mailingContext),
    ).toBe(`${'Ж'.repeat(30)}|${CONTEXT.longestStaff}|${mailingContext.link}`);
  });

  it('the default texts of a 30-character brand fit the limit', () => {
    const context = { ...mailingContext, salon: 'Я'.repeat(30) };
    for (const text of Object.values(MAILING_SCENARIO_DEFAULT_TEXTS))
      expect(scenario(text, context)).toBeNull();
    expect(
      campaign(
        `${MAILING_CAMPAIGN_DEFAULT_TEXT}скидка 10% до пятницы {link}`,
        context,
      ),
    ).toBeNull();
  });

  it('a text over two SMS is too long', () => {
    expect(campaign('{clientName}' + 'я'.repeat(134))).toBe(
      SmsTextProblem.TOO_LONG,
    );
    expect(campaign('   ')).toBe(SmsTextProblem.EMPTY);
  });
});

describe('abonement and bonus texts with the booking link of the location', () => {
  const template = '{salon}: осталось {visits} до {validUntil}. Запись: {link}';

  it('measures the real network address, not the short link', () => {
    const context = { ...CONTEXT, bookingPageLink: NETWORK_LINK };
    expect(worstCaseAbonementText(template, context)).toContain(NETWORK_LINK);
    expect(
      worstCaseBonusText('{salon}: {balanceText}. {link}', context),
    ).toContain(NETWORK_LINK);
  });

  it('refuses a text that fits with a short link but not with the network address', () => {
    const long = `${'Ж'.repeat(30)} {visits} до {validUntil}. {link}`;
    expect(smsTextProblem(long, CONTEXT, SmsTextFamily.ABONEMENT)).toBeNull();
    expect(
      smsTextProblem(
        long,
        { ...CONTEXT, bookingPageLink: NETWORK_LINK },
        SmsTextFamily.ABONEMENT,
      ),
    ).toBe(SmsTextProblem.TOO_LONG);
  });
});
