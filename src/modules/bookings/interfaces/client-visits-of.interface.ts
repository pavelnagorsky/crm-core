/** Whose visits to read. */
export interface ClientVisitsOf {
  brandId: string;
  clientId: string | null;
  /** Opened to them by a link. */
  bookingIds?: string[];
}
