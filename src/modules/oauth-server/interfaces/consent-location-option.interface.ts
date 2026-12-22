import { AiAction } from '../../assistant-tools/enums/ai-action.enum.js';
import { AiSection } from '../../assistant-tools/enums/ai-section.enum.js';

export interface ConsentLocationOption {
  id: string;
  name: string;
  sections: AiSection[];
  /** What a WRITE connection may change here; empty: «Смотреть и вести записи» is not possible. */
  actions: AiAction[];
}
