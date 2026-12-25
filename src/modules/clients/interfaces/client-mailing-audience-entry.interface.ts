/** A client with a visit and the location of the last one: where a mailing goes from. */
export interface ClientMailingAudienceEntry {
  clientId: string;
  lastVisitLocationId: string;
  lastVisitAt: Date;
}
