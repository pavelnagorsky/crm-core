import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { IMcpConfig } from '../../config/interfaces/mcp-config.interface.js';

/**
 * Routes of the MCP host (the MCP endpoint and the OAuth server of AI agents) answer only on that host. nginx of the `api` host also refuses `/mcp`, but Express matches
 * paths case-insensitively and with double slashes, so this check in the application is the main one.
 */
@Injectable()
export class McpHostGuard implements CanActivate {
  private readonly host: string;

  constructor(config: ConfigService) {
    this.host = new URL(
      config.getOrThrow<IMcpConfig>('mcp').publicUrl,
    ).host.toLowerCase();
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if ((request.headers.host ?? '').toLowerCase() !== this.host)
      throw new NotFoundException();
    return true;
  }
}
