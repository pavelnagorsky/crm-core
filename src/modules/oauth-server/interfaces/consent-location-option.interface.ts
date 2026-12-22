import { AiSection } from '../../assistant-tools/enums/ai-section.enum.js';

export interface ConsentLocationOption {
  id: string;
  name: string;
  sections: AiSection[];
  /** «Смотреть и вести записи» is possible here. */
  canManageBookings: boolean;
}
