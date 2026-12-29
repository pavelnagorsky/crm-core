import { JsonObject } from '../mapping/json-reader.js';

export interface BepaidAnswer {
  status: number;
  /** Null: it was not JSON, so nothing can be concluded from it. */
  body: JsonObject | null;
}
