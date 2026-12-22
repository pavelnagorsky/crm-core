import { PermissionRequirement } from '../../../../access/interfaces/permission-requirement.interface.js';

/** A section of Klendo an AI agent may read, as get_context names it. */
export interface ContextSection {
  /** «записи и календарь» */
  title: string;
  /** Tools of the section, for the model. */
  tools: readonly string[];
  /** Permissions to read the whole section. */
  full: readonly PermissionRequirement[];
  /** Permissions to read only one's own part (their bookings, shifts, pay). */
  own?: readonly PermissionRequirement[];
}
