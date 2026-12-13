import { SmsMessageKind } from '@prisma/client';

/** SMS of a mailing (docs/mailings-api.md): the three scenarios, a one-off mailing and its test to staff. */
export type SmsMailingKind = Extract<
  SmsMessageKind,
  | 'MAILING_REPEAT'
  | 'MAILING_LAPSED'
  | 'MAILING_BIRTHDAY'
  | 'MAILING_CAMPAIGN'
  | 'MAILING_TEST'
>;
