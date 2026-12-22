/** What the loopback call got back. */
export interface ApiCallResponse {
  status: number;
  contentType: string;
  /** Parsed JSON, or null for a file and an empty answer. */
  json: unknown;
  /** Bytes of the answer. */
  size: number;
}
