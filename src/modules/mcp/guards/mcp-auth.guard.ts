import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Response } from 'express';
import { IMcpConfig } from '../../../config/interfaces/mcp-config.interface.js';
import { McpAccessTokenPayload } from '../../oauth-server/interfaces/mcp-access-token-payload.interface.js';
import { OAuthConnectionsFacade } from '../../oauth-server/services/oauth-connections.facade.js';
import { normalizeResource } from '../../oauth-server/utils/normalize-resource.js';
import { McpRequest } from '../interfaces/mcp-request.interface.js';
import { McpContextService } from '../services/mcp-context.service.js';

/**
 * Bearer MCP access token: signed with its own secret (a cabinet token never passes), audience and issuer of this
 * MCP server, a working connection. A failure answers 401 with the address of the resource metadata, where the
 * program finds how to connect again.
 */
@Injectable()
export class McpAuthGuard implements CanActivate {
  private readonly secret: string;
  private readonly publicUrl: string;

  constructor(
    private readonly jwt: JwtService,
    private readonly connections: OAuthConnectionsFacade,
    private readonly contexts: McpContextService,
    config: ConfigService,
  ) {
    const mcp = config.getOrThrow<IMcpConfig>('mcp');
    this.secret = mcp.accessTokenSecret;
    this.publicUrl = normalizeResource(mcp.publicUrl) ?? mcp.publicUrl;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<McpRequest>();
    const response = http.getResponse<Response>();
    const deny = () => {
      response.setHeader(
        'WWW-Authenticate',
        `Bearer resource_metadata="${this.publicUrl}/.well-known/oauth-protected-resource"`,
      );
      return new UnauthorizedException();
    };

    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) throw deny();
    let payload: McpAccessTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<McpAccessTokenPayload>(token, {
        secret: this.secret,
        audience: this.publicUrl,
        issuer: this.publicUrl,
        algorithms: ['HS256'],
      });
    } catch {
      throw deny();
    }
    if (typeof payload.cid !== 'string' || typeof payload.sub !== 'string')
      throw deny();
    const now = new Date();
    const connection = await this.connections.resolveActive(payload.cid, now);
    if (!connection || connection.userId !== payload.sub) throw deny();
    const mcp = await this.contexts.build(connection, now);
    if (!mcp) throw deny();
    await this.connections.touch(connection, now);
    request.mcp = mcp;
    return true;
  }
}
