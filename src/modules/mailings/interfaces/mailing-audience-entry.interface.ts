/** A client a one-off mailing goes to, and the location of the last visit it goes from. */
export interface MailingAudienceEntry {
  clientId: string;
  locationId: string;
  lastVisitAt: Date;
}
