/** Variables a stored SMS text may hold. */
export const SMS_TEXT_VARIABLES = [
  'salon',
  'date',
  'time',
  'clientName',
  'staff',
  'address',
  'locationPhone',
  'link',
] as const;

export type SmsTextVariable = (typeof SMS_TEXT_VARIABLES)[number];

/** Worst case of the client name when the length is checked. */
export const SMS_CLIENT_NAME_RESERVE = 20;
/** Longest text that may be saved: two SMS in Cyrillic or in GSM-7. */
export const SMS_MAX_UCS2 = 134;
export const SMS_MAX_GSM = 306;
/** A stored template (column size). */
export const SMS_TEMPLATE_MAX_LENGTH = 300;
/** A rendered text is cut to the column size. */
export const SMS_RENDERED_MAX_LENGTH = 1000;
