import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';

/**
 * The MCP spec asks to check `Origin` against DNS rebinding. There are no browser clients yet, and server clients do
 * not send it, so any request with an Origin is refused.
 */
@Injectable()
export class McpOriginGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (request.headers.origin !== undefined) throw new ForbiddenException();
    return true;
  }
}
