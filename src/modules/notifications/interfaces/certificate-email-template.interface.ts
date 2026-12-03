import { EmailTemplate } from '../enums/email-template.enum.js';

/** The emails about a gift certificate. */
export type CertificateEmailTemplate = Extract<
  EmailTemplate,
  | EmailTemplate.CERTIFICATE_LINK
  | EmailTemplate.CERTIFICATE_REDEEMED
  | EmailTemplate.CERTIFICATE_EXPIRING
>;
