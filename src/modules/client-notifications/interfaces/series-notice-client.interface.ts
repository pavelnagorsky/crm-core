/** A client a message about a series goes to. */
export interface SeriesNoticeClient {
  id: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
}
