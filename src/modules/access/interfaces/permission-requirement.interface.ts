import { Permission } from './permission.interface.js';

/** One required permission, or alternatives of which one is enough. A list of requirements needs every item. */
export type PermissionRequirement = Permission | Permission[];
