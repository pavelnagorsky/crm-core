import { ApiOperation } from './api-operation.interface.js';

export interface FoundOperation extends ApiOperation {
  /** Fields of the body with a word of the query. */
  matchedFields: string[];
}
