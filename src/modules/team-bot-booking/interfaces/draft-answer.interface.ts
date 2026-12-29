import { DraftData } from './draft-data.type.js';
import { DraftExtras } from './draft-extras.interface.js';

/** What a press or a text does to the draft. */
export interface DraftAnswer {
  /** Null: nothing is changed, only shown. */
  data: DraftData | null;
  extras: DraftExtras;
}
