/** Variables of the SMS about a booking. */
export const SMS_BOOKING_TEXT_VARIABLES = [
  'salon',
  'date',
  'time',
  'clientName',
  'staff',
  'address',
  'locationPhone',
  'link',
] as const;

/**
 * Variables of the SMS about one group session: those of a booking, {service} the name of the
 * service and {reason} why it was cancelled, a sentence with its full stop («Заболел тренер.»).
 */
export const SMS_SESSION_TEXT_VARIABLES = [
  ...SMS_BOOKING_TEXT_VARIABLES,
  'service',
  'reason',
] as const;

/**
 * Variables of the SMS about a series of group sessions: {days} is «по четвергам» or «вт, чт»,
 * {date} the day it starts from, with the last day when the series has one («17.12 по 04.03»),
 * {link} the booking page.
 */
export const SMS_SERIES_TEXT_VARIABLES = [
  'salon',
  'service',
  'days',
  'time',
  'date',
  'staff',
  'reason',
  'link',
] as const;

/**
 * Variables of the SMS about a certificate: {amount} is the face value or the payment
 * ("40 BYN"), {balance} the balance, {validUntil} is "ДД.ММ.ГГГГ", {code} is "K7M-4QX2",
 * {link} is the full link to the public page of the certificate.
 */
export const SMS_CERTIFICATE_TEXT_VARIABLES = [
  'salon',
  'amount',
  'balance',
  'validUntil',
  'code',
  'link',
] as const;

/**
 * Variables of the SMS about an abonement: {name} is its name, {visits} the free visits with the
 * noun ("3 визита"), {validUntil} is "ДД.ММ.ГГГГ", {link} the link to the booking page.
 */
export const SMS_ABONEMENT_TEXT_VARIABLES = [
  'salon',
  'name',
  'visits',
  'validUntil',
  'link',
] as const;

/**
 * Variables of the SMS about bonuses and levels: {amount} is bonuses with the noun ("3 бонуса"),
 * for LEVEL_EXPIRING the money left to keep the level ("600 BYN"); {balance} the balance as a
 * number; {balanceText} the balance with the noun ("120 бонусов"); {date} is "ДД.ММ.ГГГГ";
 * {level} the level name; {reward} what the level gives ("скидка 10% на услуги"); {friend} the
 * first name of the referred client; {link} the booking page.
 */
export const SMS_BONUS_TEXT_VARIABLES = [
  'salon',
  'amount',
  'balance',
  'balanceText',
  'date',
  'level',
  'reward',
  'friend',
  'link',
] as const;

/**
 * Variables of a scenario mailing (docs/mailings-api.md, section 4): {clientName} the first name,
 * {salon} the brand, {service} the service of the visit (cut to SMS_SERVICE_NAME_RESERVE with «…»),
 * {staff} the staff member, {link} the short link to the booking page.
 */
export const SMS_MAILING_TEXT_VARIABLES = [
  'clientName',
  'salon',
  'service',
  'staff',
  'link',
] as const;

/** Variables of a one-off mailing: it has no visit, so no service and no staff. */
export const SMS_MAILING_CAMPAIGN_TEXT_VARIABLES = [
  'clientName',
  'salon',
  'link',
] as const;

/** Variables a stored SMS text may hold. */
export const SMS_TEXT_VARIABLES = [
  ...SMS_BOOKING_TEXT_VARIABLES,
  'amount',
  'balance',
  'validUntil',
  'code',
  'name',
  'visits',
  'balanceText',
  'level',
  'reward',
  'friend',
  'service',
  'days',
  'reason',
] as const;

export type SmsTextVariable = (typeof SMS_TEXT_VARIABLES)[number];

/** Worst case of the name of an abonement when the length is checked; a longer name only makes a longer SMS. */
export const SMS_ABONEMENT_NAME_RESERVE = 20;

/** Worst case of a level name when the length is checked; a longer name only makes a longer SMS. */
export const SMS_LEVEL_NAME_RESERVE = 15;

/** Longest service name in a mailing: a longer one is cut to it with «…» when sent. */
export const SMS_SERVICE_NAME_RESERVE = 30;

/** Worst case of a cancellation reason when the length is checked; a longer one only makes a longer SMS. */
export const SMS_REASON_RESERVE = 20;

/** Worst case of the client name when the length is checked. */
export const SMS_CLIENT_NAME_RESERVE = 20;
/** Longest text that may be saved: two SMS in Cyrillic or in GSM-7. */
export const SMS_MAX_UCS2 = 134;
export const SMS_MAX_GSM = 306;
/** A stored template (column size). */
export const SMS_TEMPLATE_MAX_LENGTH = 300;
/** A rendered text is cut to the column size. */
export const SMS_RENDERED_MAX_LENGTH = 1000;
