import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { AccessService } from '../../access/services/access.service.js';
import { AuthenticatedRequest } from '../interfaces/authenticated-request.interface.js';

/**
 * Runs after the JWT check. Rejects tokens of a deleted user or issued before the sessions ended, and fills
 * `request.user` with the current access from the shared cache: no database query on a cache hit.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly access: AccessService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = request.user;
    if (!token) throw new UnauthorizedException();

    const access = await this.access.userAccess(token.sub);
    if (!access) throw new UnauthorizedException();
    const validFrom = Math.max(
      access.sessionsRevokedAt ?? 0,
      access.signedOutAt ?? 0,
    );
    if (validFrom && (token.iat ?? 0) * 1000 < validFrom)
      throw new UnauthorizedException();

    request.user = {
      ...token,
      role: access.role,
      brandMemberships: access.brandMemberships,
      locationMemberships: access.locationMemberships,
      permissions: access.permissions,
    };
    return true;
  }
}
