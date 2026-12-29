import { Permission } from '../../access/interfaces/permission.interface.js';

/** A page of the cabinet: where it is, what its button says and who sees it. */
export interface CabinetPageRow {
  /** After `/app/locations/:id/` or, `ofBrand`, `/app/brands/:id/`. */
  path: string;
  ofBrand?: boolean;
  button: string;
  /** As the route of the cabinet asks for it. */
  permission: Permission;
}
