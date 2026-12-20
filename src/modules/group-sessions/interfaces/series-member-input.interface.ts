/** A client to be booked for every session of a series. */
export interface SeriesMemberInput {
  seriesId: string;
  clientId: string;
  partySize: number;
  /** Local day of the first session, YYYY-MM-DD. */
  fromDate: string;
  createdByUserId: string | null;
}
