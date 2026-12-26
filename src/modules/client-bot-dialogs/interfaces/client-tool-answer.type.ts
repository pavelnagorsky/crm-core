import { DialogEnding } from './dialog-ending.interface.js';

/** A call either ends the answer or gives the model something to read. */
export type ClientToolAnswer =
  | { ending: DialogEnding }
  | { forModel: string }
  /** Words of the model: checked before they are sent. */
  | { text: string; choices: string[] };
