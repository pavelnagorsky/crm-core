/** Why a row of the import file was skipped. */
export enum ClientImportRowReason {
  NAME_MISSING = 'NAME_MISSING',
  /** First or last name longer than 100 characters. */
  NAME_TOO_LONG = 'NAME_TOO_LONG',
  PHONE_MISSING = 'PHONE_MISSING',
  PHONE_INVALID = 'PHONE_INVALID',
  EMAIL_INVALID = 'EMAIL_INVALID',
  /** Not a date as DD.MM.YYYY or YYYY-MM-DD, or before 1900. */
  BIRTH_DATE_INVALID = 'BIRTH_DATE_INVALID',
  BIRTH_DATE_IN_FUTURE = 'BIRTH_DATE_IN_FUTURE',
  /** Longer than 20 characters and not a known gender word. */
  GENDER_INVALID = 'GENDER_INVALID',
  /** Not a percent above 0 and up to 100 with up to two decimals. */
  DISCOUNT_INVALID = 'DISCOUNT_INVALID',
  /** Notes longer than 1000 characters. */
  NOTES_TOO_LONG = 'NOTES_TOO_LONG',
}
