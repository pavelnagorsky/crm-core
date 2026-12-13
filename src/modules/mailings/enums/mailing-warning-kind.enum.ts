/** Why scenario messages of a location go out worse or not at all (docs/mailings-api.md, section 3.1). */
export enum MailingWarningKind {
  NO_SMS_SERVICE = 'NO_SMS_SERVICE',
  NO_BOOKING_PAGE = 'NO_BOOKING_PAGE',
  PROMOTION_ENDED = 'PROMOTION_ENDED',
}
