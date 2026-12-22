import { Permission } from '../../access/interfaces/permission.interface.js';

/** A row of tools under one set of permissions: a section to read or an action to take. */
export interface ToolAccessRow {
  /** «записи и календарь»: how get_context names it. */
  title: string;
  /** Tools of the row, for the model. */
  tools: readonly string[];
  /** One of these covers all of it. */
  full: readonly Permission[];
  /** One of these covers only one's own part. */
  own?: readonly Permission[];
}
