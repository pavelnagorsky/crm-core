/** What was typed about a client; at least one is set. */
export interface TypedClient {
  name: string | null;
  /** Stored form. */
  phone: string | null;
  /** The last four digits of a number. */
  tail: string | null;
}
