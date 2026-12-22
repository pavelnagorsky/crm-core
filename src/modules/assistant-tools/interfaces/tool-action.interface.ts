import { AiAction } from '../enums/ai-action.enum.js';
import { ToolAccessRow } from './tool-access-row.interface.js';

/**
 * What an AI agent of a WRITE connection may change: the one row behind the consent screen, get_context and the
 * permissions of the write tools, the same as the routes of the cabinet.
 */
export interface ToolAction extends ToolAccessRow {
  action: AiAction;
}
