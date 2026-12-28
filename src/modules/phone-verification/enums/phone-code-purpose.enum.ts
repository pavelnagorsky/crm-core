/** What a code is asked for. The code itself opens both: only who may ask and the limits differ. */
export enum PhoneCodePurpose {
  BOOKING = 'BOOKING',
  /** «Мои записи» (docs/guest-page-api.md). */
  GUEST_PAGE = 'GUEST_PAGE',
}
