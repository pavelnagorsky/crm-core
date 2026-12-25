import { ZodType } from 'zod';
import { PermissionRequirement } from '../../access/interfaces/permission-requirement.interface.js';
import { ToolAudience } from '../enums/tool-audience.enum.js';
import { ToolKind } from '../enums/tool-kind.enum.js';
import { ToolLocations } from '../enums/tool-locations.enum.js';
import { ToolPreviewResult } from './tool-preview.interface.js';
import { ToolResult } from './tool-result.interface.js';
import { ToolRunContext } from './tool-run-context.interface.js';

/**
 * One tool: a second controller over the domain services. It declares its input and permissions; `ToolExecutor`
 * checks them, limits, logs and translates errors, so `run` only calls the domain and writes the answer text.
 */
export interface AssistantTool<I = unknown> {
  /** snake_case, unique: get_report. */
  name: string;
  /** English, for the model: what the tool answers and when to call it. Asking the person first is up to the adapter. */
  description: string;
  /** zod object; `location_id` is optional when the connection has one location. */
  input: ZodType<I>;
  audience: ToolAudience;
  kind: ToolKind;
  /**
   * As in `@Permissions`: every item is required, one permission of an array is enough. Checked in the call's location
   * (or the brand when there is none). Never empty for a salon tool; a platform tool leaves it empty: it needs the
   * live ADMIN role, and the API routes it calls check their own permissions.
   */
  permissions: PermissionRequirement[];
  /** Default ONE. */
  locations?: ToolLocations;
  /** Calls a day per connection on top of the common limit (find_clients pages). */
  dailyLimit?: number;
  /** A cancellation or a move: counts toward the smaller daily limit of write tools. */
  cancelsOrMoves?: boolean;
  run(input: I, ctx: ToolRunContext): Promise<ToolResult>;
  /** What `run` would do, nothing is written. Salon tools of kind WRITE have it: the dialogue shows it with a button. */
  preview?(input: I, ctx: ToolRunContext): Promise<ToolPreviewResult>;
}
