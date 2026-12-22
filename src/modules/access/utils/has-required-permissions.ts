import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import {
  PERMISSION_REGISTRY,
  isRegisteredPermission,
} from '../constants/permission-registry.js';
import { PermissionScope } from '../enums/permission-scope.enum.js';
import { PermissionRequirement } from '../interfaces/permission-requirement.interface.js';
import { PermissionScopeIds } from '../interfaces/permission-scope-ids.interface.js';
import { hasPermission } from './assert-permission.js';

/**
 * Every requirement holds in the given brand or location: one alternative of a group is enough. A B/L permission is
 * checked in the location when there is one, otherwise in the brand. An empty list fails closed.
 */
export function hasRequiredPermissions(
  token: TokenPayloadDto | undefined,
  requirements: readonly PermissionRequirement[],
  { brandId, locationId }: PermissionScopeIds,
): boolean {
  if (!token || !requirements.length) return false;
  return requirements.every((requirement) => {
    const alternatives = Array.isArray(requirement)
      ? requirement
      : [requirement];
    return alternatives.some((permission) => {
      if (!isRegisteredPermission(permission)) return false;
      const scope = PERMISSION_REGISTRY[permission.claim].scope;
      const local =
        scope === PermissionScope.LOCATION ||
        (scope === PermissionScope.BRAND_OR_LOCATION && !!locationId);
      const scopeId = local ? locationId : brandId;
      return !!scopeId && hasPermission(token, permission, scopeId, local);
    });
  });
}
