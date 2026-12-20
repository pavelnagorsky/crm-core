import { MoneyUtils } from '../../../shared/money/money.utils.js';
import {
  SMS_ABONEMENT_NAME_RESERVE,
  SMS_ABONEMENT_TEXT_VARIABLES,
  SMS_BONUS_TEXT_VARIABLES,
  SMS_BOOKING_TEXT_VARIABLES,
  SMS_CERTIFICATE_TEXT_VARIABLES,
  SMS_CLIENT_NAME_RESERVE,
  SMS_LEVEL_NAME_RESERVE,
  SMS_MAILING_CAMPAIGN_TEXT_VARIABLES,
  SMS_MAILING_TEXT_VARIABLES,
  SMS_MAX_GSM,
  SMS_MAX_UCS2,
  SMS_REASON_RESERVE,
  SMS_SERIES_TEXT_VARIABLES,
  SMS_SERVICE_NAME_RESERVE,
  SMS_SESSION_TEXT_VARIABLES,
} from '../constants/sms-text.constants.js';
import { SmsEncoding } from '../enums/sms-encoding.enum.js';
import { SmsTextFamily } from '../enums/sms-text-family.enum.js';
import { SmsTextProblem } from '../enums/sms-text-problem.enum.js';
import { SmsLength } from '../interfaces/sms-length.interface.js';
import { SmsLengthContext } from '../interfaces/sms-length-context.interface.js';
import { renderSmsText, smsTextVariables } from './sms-text.rules.js';

/** GSM 03.38 basic set: one septet each. */
const GSM_BASIC = new Set(
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?' +
    '¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà',
);
/** GSM 03.38 extension: an escape plus the character, two septets each. */
const GSM_EXTENSION = new Set('^{}\\[~]|€\f');

const GSM_LIMITS = { one: 160, part: 153 };
const UCS2_LIMITS = { one: 70, part: 67 };

/**
 * The longest amount of a certificate text. The largest face value is 100000.00 and is written
 * whole (`100 000`, 7 characters); the longest label is the largest fractional one, `99 999,99`
 * (9 characters).
 */
const CERTIFICATE_AMOUNT_WORST = '99999.99';

/** Cyrillic, so a Latin text with a client name counts as UCS-2: the worst case. */
const CLIENT_NAME_WORST = 'Ж'.repeat(SMS_CLIENT_NAME_RESERVE);

const WORST_SESSION = {
  service: 'Ж'.repeat(SMS_ABONEMENT_NAME_RESERVE),
  reason: 'Ж'.repeat(SMS_REASON_RESERVE),
};

function gsmSeptets(text: string): number | null {
  let septets = 0;
  for (const char of text) {
    if (GSM_BASIC.has(char)) septets += 1;
    else if (GSM_EXTENSION.has(char)) septets += 2;
    else return null;
  }
  return septets;
}

/** Length and number of SMS of a final text. */
export function smsLength(text: string): SmsLength {
  const septets = gsmSeptets(text);
  const encoding = septets === null ? SmsEncoding.UCS2 : SmsEncoding.GSM7;
  const length = septets ?? text.length;
  const limits = septets === null ? UCS2_LIMITS : GSM_LIMITS;
  const segments = length <= limits.one ? 1 : Math.ceil(length / limits.part);
  return { encoding, length, segments };
}

/** The text with the longest values it may get at this location. */
export function worstCaseText(
  template: string,
  context: SmsLengthContext,
): string {
  return renderSmsText(template, {
    ...WORST_SESSION,
    salon: context.salon,
    address: context.address ?? '',
    locationPhone: context.locationPhone ?? '',
    staff: context.longestStaff,
    clientName: CLIENT_NAME_WORST,
    date: '00.00',
    time: '00:00',
    link: context.link,
  });
}

/**
 * The text about a series with the longest values it may get: a service name and a reason of their
 * reserves, the longest days («пн, вт, ср, чт, пт, сб»), both days of the term, the real booking link.
 */
export function worstCaseSeriesText(
  template: string,
  context: SmsLengthContext,
): string {
  return renderSmsText(template, {
    ...WORST_SESSION,
    salon: context.salon,
    days: 'пн, вт, ср, чт, пт, сб',
    time: '00:00',
    date: '00.00 по 00.00',
    staff: context.longestStaff,
    link: context.bookingPageLink,
  });
}

/**
 * The text about a certificate with the longest values it may get: the longest amount label
 * (`99 999,99` and the currency of the location, written as in the real text, with no-break
 * spaces), a full date, a code, the real link.
 */
export function worstCaseCertificateText(
  template: string,
  context: SmsLengthContext,
): string {
  const money = MoneyUtils.formatCurrencyShort(
    CERTIFICATE_AMOUNT_WORST,
    context.currency,
  );
  return renderSmsText(template, {
    salon: context.salon,
    amount: money,
    balance: money,
    validUntil: '00.00.0000',
    code: 'XXX-XXXX',
    link: context.certificateLink,
  });
}

/**
 * The text about an abonement with the longest values it may get: a name of the reserve length,
 * the longest count of visits ("200 визитов"), a full date and the real booking link of the
 * location (a network page address is longer than a short link).
 */
export function worstCaseAbonementText(
  template: string,
  context: SmsLengthContext,
): string {
  return renderSmsText(template, {
    salon: context.salon,
    name: 'Ж'.repeat(SMS_ABONEMENT_NAME_RESERVE),
    visits: '200 визитов',
    validUntil: '00.00.0000',
    link: context.bookingPageLink,
  });
}

/**
 * The text about bonuses with the longest values it may get: the longest of a bonus count with its
 * noun and a money label for {amount}, a seven-digit balance, a level name of the reserve length, a
 * fractional discount, a first name of the client name reserve, a full date, the real booking link
 * of the location.
 */
export function worstCaseBonusText(
  template: string,
  context: SmsLengthContext,
): string {
  const bonuses = '100 000 бонусов';
  const money = MoneyUtils.formatCurrencyShort(
    CERTIFICATE_AMOUNT_WORST,
    context.currency,
  );
  return renderSmsText(template, {
    salon: context.salon,
    amount: money.length > bonuses.length ? money : bonuses,
    balance: '9 999 999',
    balanceText: '9 999 999 бонусов',
    date: '00.00.0000',
    level: 'Ж'.repeat(SMS_LEVEL_NAME_RESERVE),
    reward: 'скидка 99,99% на услуги',
    friend: CLIENT_NAME_WORST,
    link: context.bookingPageLink,
  });
}

/**
 * The text of a mailing with the longest values it may get: a first name of the client name
 * reserve, a service name of its reserve, the longest staff name of the brand, the real link
 * (docs/mailings-api.md, section 4). A one-off mailing has no {service} and {staff}: its own
 * family refuses them.
 */
export function worstCaseMailingText(
  template: string,
  context: SmsLengthContext,
): string {
  return renderSmsText(template, {
    salon: context.salon,
    clientName: CLIENT_NAME_WORST,
    service: 'Ж'.repeat(SMS_SERVICE_NAME_RESERVE),
    staff: context.longestStaff,
    link: context.link,
  });
}

const KNOWN_VARIABLES: Record<SmsTextFamily, readonly string[]> = {
  [SmsTextFamily.BOOKING]: SMS_BOOKING_TEXT_VARIABLES,
  [SmsTextFamily.SESSION]: SMS_SESSION_TEXT_VARIABLES,
  [SmsTextFamily.SERIES]: SMS_SERIES_TEXT_VARIABLES,
  [SmsTextFamily.CERTIFICATE]: SMS_CERTIFICATE_TEXT_VARIABLES,
  [SmsTextFamily.ABONEMENT]: SMS_ABONEMENT_TEXT_VARIABLES,
  [SmsTextFamily.BONUS]: SMS_BONUS_TEXT_VARIABLES,
  [SmsTextFamily.MAILING]: SMS_MAILING_TEXT_VARIABLES,
  [SmsTextFamily.MAILING_CAMPAIGN]: SMS_MAILING_CAMPAIGN_TEXT_VARIABLES,
};

const WORST_CASE: Record<
  SmsTextFamily,
  (template: string, context: SmsLengthContext) => string
> = {
  [SmsTextFamily.BOOKING]: worstCaseText,
  [SmsTextFamily.SESSION]: worstCaseText,
  [SmsTextFamily.SERIES]: worstCaseSeriesText,
  [SmsTextFamily.CERTIFICATE]: worstCaseCertificateText,
  [SmsTextFamily.ABONEMENT]: worstCaseAbonementText,
  [SmsTextFamily.BONUS]: worstCaseBonusText,
  [SmsTextFamily.MAILING]: worstCaseMailingText,
  [SmsTextFamily.MAILING_CAMPAIGN]: worstCaseMailingText,
};

/** Why the template cannot be saved, or null. */
export function smsTextProblem(
  template: string,
  context: SmsLengthContext,
  family: SmsTextFamily = SmsTextFamily.BOOKING,
): SmsTextProblem | null {
  if (!template.trim()) return SmsTextProblem.EMPTY;
  const known: readonly string[] = KNOWN_VARIABLES[family];
  if (smsTextVariables(template).some((name) => !known.includes(name)))
    return SmsTextProblem.UNKNOWN_VARIABLE;
  const { encoding, length } = smsLength(WORST_CASE[family](template, context));
  const max = encoding === SmsEncoding.GSM7 ? SMS_MAX_GSM : SMS_MAX_UCS2;
  return length > max ? SmsTextProblem.TOO_LONG : null;
}
