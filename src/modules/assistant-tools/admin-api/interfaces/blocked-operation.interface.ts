/** An API operation the platform admin's AI agent never calls. */
export interface BlockedOperation {
  /** HTTP method, or `*` for every method. */
  method: string;
  /** OpenAPI path template. */
  template: string;
  /** Also every path under the template. */
  prefix?: boolean;
  /** Why: a test and the docs show it. */
  reason: string;
}
