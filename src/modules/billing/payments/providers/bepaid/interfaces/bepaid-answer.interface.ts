import { JsonObject } from '../mapping/json-reader.js';

export interface BepaidAnswer {
  status: number;
  /** Empty when the answer was not a JSON object. */
  body: JsonObject;
}
