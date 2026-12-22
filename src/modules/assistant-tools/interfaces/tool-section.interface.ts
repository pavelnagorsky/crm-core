import { Permission } from '../../access/interfaces/permission.interface.js';
import { AiSection } from '../enums/ai-section.enum.js';

/**
 * A section of Klendo an AI agent may read: the one row behind the consent screen, get_context and the permissions of
 * the tools of the section.
 */
export interface ToolSection {
  section: AiSection;
  /** «записи и календарь»: how get_context names it. */
  title: string;
  /** Tools of the section, for the model. */
  tools: readonly string[];
  /** One of these reads the whole section. */
  full: readonly Permission[];
  /** One of these reads only one's own part. */
  own?: readonly Permission[];
}
