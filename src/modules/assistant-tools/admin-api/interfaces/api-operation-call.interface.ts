import { ApiQueryValue } from './api-query-value.interface.js';

/** One operation with its input, as the model named it: nothing is checked yet. */
export interface ApiOperationCall {
  method: string;
  /** OpenAPI path template. */
  path: string;
  params?: Record<string, string>;
  query?: Record<string, ApiQueryValue>;
  body?: unknown;
}
