import { SmsMessageKind } from '@prisma/client';

/** SMS about a gift certificate: the link sent by hand, a payment with it, the end of its term. */
export type SmsCertificateKind = Extract<
  SmsMessageKind,
  'CERTIFICATE_LINK' | 'CERTIFICATE_REDEEMED' | 'CERTIFICATE_EXPIRING'
>;
