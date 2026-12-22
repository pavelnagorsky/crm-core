import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Response } from 'express';
import { OAuthConnectionsFacade } from '../../oauth-server/services/oauth-connections.facade.js';
import { McpRequest } from '../interfaces/mcp-request.interface.js';
import { McpContextService } from '../services/mcp-context.service.js';

/**
 * Bearer MCP access token of a working connection (the OAuth server checks the signature, audience and issuer; a
 * cabinet token never passes). A failure answers 401 with the address of the resource metadata, where the program
 * finds how to connect again.
 */
@Injectable()
export class McpAuthGuard implements CanActivate {
  constructor(
    private readonly connections: OAuthConnectionsFacade,
    private readonly contexts: McpContextService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<McpRequest>();
    const response = http.getResponse<Response>();
    const deny = () => {
      response.setHeader(
        'WWW-Authenticate',
        `Bearer resource_metadata="${this.connections.resourceMetadataUrl}"`,
      );
      return new UnauthorizedException();
    };

    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) throw deny();
    const now = new Date();
    const connection = await this.connections.verifyAccessToken(token, now);
    if (!connection) throw deny();
    const mcp = await this.contexts.build(connection, now);
    if (!mcp) throw deny();
    await this.connections.touch(connection, now);
    request.mcp = mcp;
    return true;
  }
}
