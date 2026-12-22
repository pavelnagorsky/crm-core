import { AiSection } from '../enums/ai-section.enum.js';
import { ToolAccessRow } from './tool-access-row.interface.js';

/**
 * A section of Klendo an AI agent may read: the one row behind the consent screen, get_context and the permissions of
 * the tools of the section.
 */
export interface ToolSection extends ToolAccessRow {
  section: AiSection;
}
