import { ToolPreview } from '../../assistant-tools/interfaces/tool-preview.interface.js';

/** What the model wants to do, checked by the tool: the person decides. */
export interface OfferedAction {
  tool: string;
  input: Record<string, unknown>;
  preview: ToolPreview;
  /** What else the person asked for, their words. */
  rest: string | null;
}
