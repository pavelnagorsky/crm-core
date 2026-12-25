/** A checked call of the running API on behalf of the platform admin. */
export interface ApiCallRequest {
  method: string;
  /** Path already built from the template and checked params. */
  path: string;
  query: URLSearchParams;
  body?: unknown;
  userId: string;
  /** Some operations refuse to work without one. */
  idempotencyKey?: string;
}
