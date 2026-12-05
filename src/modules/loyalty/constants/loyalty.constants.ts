import { LoyaltyAccountType } from '../enums/loyalty-account-type.enum.js';

/** Certificate code characters: no 0, O, 1, I, L (docs/loyalty-stage1-api.md, «Код и ссылка»). */
export const CERTIFICATE_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const CERTIFICATE_CODE_LENGTH = 7;
/** The hyphen of the displayed code goes after this many characters: K7M-4QX2. */
export const CERTIFICATE_CODE_GROUP = 3;

/**
 * Public link characters: the blank prints the link to type by hand, so no 0, O, o, 1, I, l.
 * 56^11 keeps the link as hard to guess as 10 characters of [0-9A-Za-z].
 */
export const PUBLIC_TOKEN_ALPHABET =
  '23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz';
export const PUBLIC_TOKEN_LENGTH = 11;
/** Path of the public certificate page on the frontend: /c/<publicToken>. */
export const CERTIFICATE_PUBLIC_PATH = '/c/';

/** Digits of the displayed serial number: № 000124. */
export const CERTIFICATE_SERIAL_DIGITS = 6;

/** A random code or token repeats about once in billions of tries; a few retries are plenty. */
export const CERTIFICATE_UNIQUE_ATTEMPTS = 5;

/** «Истекает»: ACTIVE and validUntil at most this many days from today in the account zone. */
export const CERTIFICATE_EXPIRING_DAYS = 14;

/** Author of entries written by the system (expiry job). */
export const LOYALTY_SYSTEM_ACTOR_NAME = 'Автоматически';

export const CERTIFICATE_TEMPLATE_MIN_AMOUNT = '1.00';
export const CERTIFICATE_TEMPLATE_MAX_AMOUNT = '100000.00';
export const CERTIFICATE_VALIDITY_MAX_DAYS = 1095;
export const CERTIFICATE_VALIDITY_MAX_MONTHS = 36;

/** Longest typed code a booking request accepts: room for spaces and hyphens around 7 characters. */
export const CERTIFICATE_CODE_INPUT_MAX_LENGTH = 32;

/** Abonement template limits (docs/loyalty-stage3-api.md, section 2). */
export const ABONEMENT_TEMPLATE_MIN_PRICE = '1.00';
export const ABONEMENT_TEMPLATE_MAX_PRICE = '100000.00';
export const ABONEMENT_MAX_VISITS = 200;
export const ABONEMENT_MAX_LINES = 20;
export const ABONEMENT_MAX_SERVICES = 500;
export const ABONEMENT_MAX_LEVELS = 500;
export const ABONEMENT_START_WITHIN_MAX_DAYS = 365;
export const ABONEMENT_FREEZE_MAX_TIMES = 12;
export const ABONEMENT_FREEZE_MAX_DAYS = 365;

/** Account types sold by an order line: their sale columns are set (`LoyaltyAccount_sale_check`). */
export const SOLD_ACCOUNT_TYPES: readonly LoyaltyAccountType[] = [
  LoyaltyAccountType.CERTIFICATE,
  LoyaltyAccountType.ABONEMENT,
];
