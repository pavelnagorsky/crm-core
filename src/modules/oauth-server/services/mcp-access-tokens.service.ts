import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AiConnection, AiConnectionKind } from '@prisma/client';
import { IJwtConfig } from '../../../config/interfaces/jwt-config.interface.js';
import { IMcpConfig } from '../../../config/interfaces/mcp-config.interface.js';
import { mcpAccessTokenSecret } from '../../../config/mcp-access-token-secret.config.js';
import {
  BRAND_ACCESS_TOKEN_TTL_S,
  PLATFORM_ACCESS_TOKEN_TTL_S,
} from '../constants/oauth.constants.js';
import { McpAccessTokenPayload } from '../interfaces/mcp-access-token-payload.interface.js';
import { OAuthTokenResponse } from '../interfaces/oauth-token-response.interface.js';
import { McpUrls } from './mcp-urls.service.js';

/**
 * The JWT contract of MCP access tokens in one place: its own secret (never the cabinet's, checked at startup),
 * HS256, audience and issuer of this MCP server.
 */
@Injectable()
export class McpAccessTokens {
  private readonly secret: string;

  constructor(
    private readonly jwt: JwtService,
    private readonly urls: McpUrls,
    config: ConfigService,
  ) {
    this.secret = mcpAccessTokenSecret(
      config.getOrThrow<IMcpConfig>('mcp').accessTokenSecret,
      config.get<IJwtConfig>('jwt')?.accessTokenSecret,
    );
  }

  /** The token answer: a short access token for the connection and the given refresh token. */
  async issue(
    connection: AiConnection,
    refreshToken: string,
    now: Date,
  ): Promise<OAuthTokenResponse> {
    const ttl =
      connection.kind === AiConnectionKind.PLATFORM
        ? PLATFORM_ACCESS_TOKEN_TTL_S
        : BRAND_ACCESS_TOKEN_TTL_S;
    const payload: McpAccessTokenPayload = {
      sub: connection.userId,
      cid: connection.id,
    };
    const accessToken = await this.jwt.signAsync(
      { ...payload, iat: Math.floor(now.getTime() / 1000) },
      {
        secret: this.secret,
        algorithm: 'HS256',
        audience: this.urls.publicUrl,
        issuer: this.urls.publicUrl,
        expiresIn: ttl,
      },
    );
    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: ttl,
      refresh_token: refreshToken,
    };
  }

  /** The claims of a valid token of this server, or null: a bad signature, another audience, expired, malformed. */
  async verify(token: string): Promise<McpAccessTokenPayload | null> {
    try {
      const payload = await this.jwt.verifyAsync<McpAccessTokenPayload>(token, {
        secret: this.secret,
        audience: this.urls.publicUrl,
        issuer: this.urls.publicUrl,
        algorithms: ['HS256'],
      });
      return typeof payload.cid === 'string' && typeof payload.sub === 'string'
        ? payload
        : null;
    } catch {
      return null;
    }
  }
}
