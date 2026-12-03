import { MoneyUtils } from '../../../shared/money/money.utils.js';
import {
  SMS_BOOKING_TEXT_VARIABLES,
  SMS_CERTIFICATE_TEXT_VARIABLES,
  SMS_CLIENT_NAME_RESERVE,
  SMS_MAX_GSM,
  SMS_MAX_UCS2,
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

/** Why the template cannot be saved, or null. */
export function smsTextProblem(
  template: string,
  context: SmsLengthContext,
  family: SmsTextFamily = SmsTextFamily.BOOKING,
): SmsTextProblem | null {
  if (!template.trim()) return SmsTextProblem.EMPTY;
  const certificate = family === SmsTextFamily.CERTIFICATE;
  const known: readonly string[] = certificate
    ? SMS_CERTIFICATE_TEXT_VARIABLES
    : SMS_BOOKING_TEXT_VARIABLES;
  if (smsTextVariables(template).some((name) => !known.includes(name)))
    return SmsTextProblem.UNKNOWN_VARIABLE;
  const { encoding, length } = smsLength(
    certificate
      ? worstCaseCertificateText(template, context)
      : worstCaseText(template, context),
  );
  const max = encoding === SmsEncoding.GSM7 ? SMS_MAX_GSM : SMS_MAX_UCS2;
  return length > max ? SmsTextProblem.TOO_LONG : null;
}
