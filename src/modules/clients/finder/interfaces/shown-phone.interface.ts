/** A client's phone number as the person may see it. */
export interface ShownPhone {
  /** «+375 29 123-45-67», or «···-45-67» when the whole one is not theirs to see. */
  text: string;
  whole: boolean;
}
