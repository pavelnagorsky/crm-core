/**
 * Which variables an SMS text may use: the ones about a booking, a certificate, an abonement,
 * bonuses, a scenario mailing or a one-off mailing (docs/mailings-api.md, section 4).
 */
export enum SmsTextFamily {
  BOOKING = 'BOOKING',
  CERTIFICATE = 'CERTIFICATE',
  ABONEMENT = 'ABONEMENT',
  BONUS = 'BONUS',
  MAILING = 'MAILING',
  MAILING_CAMPAIGN = 'MAILING_CAMPAIGN',
}
