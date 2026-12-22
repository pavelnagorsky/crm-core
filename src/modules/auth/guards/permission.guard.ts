import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionRequirement } from '../../access/interfaces/permission-requirement.interface.js';
import { hasRequiredPermissions } from '../../access/utils/has-required-permissions.js';
import { AuthenticatedRequest } from '../interfaces/authenticated-request.interface.js';

export const PERMISSIONS_KEY = 'access:permissions';

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(context: ExecutionContext): boolean {
    const permissions = this.reflector.getAllAndOverride<
      PermissionRequirement[]
    >(PERMISSIONS_KEY, [context.getHandler(), context.getClass()]);
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user) throw new UnauthorizedException();
    if (!permissions?.length)
      throw new ForbiddenException('Permission metadata is required');
    if (
      !hasRequiredPermissions(request.user, permissions, {
        brandId: request.params.brandId,
        locationId: request.params.locationId,
      })
    )
      throw new ForbiddenException('Access denied');
    return true;
  }
}
