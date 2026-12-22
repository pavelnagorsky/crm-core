import {
  Body,
  Controller,
  HttpStatus,
  Post,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import { StrictRateLimit } from '../../../shared/decorators/strict-rate-limit.decorator.js';
import {
  CLIENT_NAME_MAX_LENGTH,
  DCR_MAX_REDIRECT_URIS,
} from '../constants/oauth.constants.js';
import { OAuthErrorCode } from '../enums/oauth-error-code.enum.js';
import { OAuthExceptionFilter } from '../filters/oauth-exception.filter.js';
import { McpHostGuard } from '../../../shared/guards/mcp-host.guard.js';
import { OAuthClientService } from '../services/oauth-client.service.js';
import { oauthError } from '../utils/oauth-error.js';
import { isAllowedRedirectUri } from '../utils/redirect-url.js';

/**
 * Dynamic Client Registration (RFC 7591) for programs without a metadata document (Cursor, VS Code, older clients).
 * A public client without a secret. Its own controller: the strict limit must not be lifted by a class-level skip.
 */
@ApiExcludeController()
@Controller('mcp/oauth')
@UseGuards(McpHostGuard)
@UseFilters(OAuthExceptionFilter)
export class OAuthRegisterController {
  constructor(private readonly clients: OAuthClientService) {}

  @Post('register')
  @StrictRateLimit()
  async register(
    @Body() body: Record<string, unknown>,
    @Res() res: Response,
  ): Promise<void> {
    const redirectUris = body?.redirect_uris;
    if (
      !Array.isArray(redirectUris) ||
      !redirectUris.length ||
      redirectUris.length > DCR_MAX_REDIRECT_URIS ||
      !redirectUris.every(isAllowedRedirectUri)
    )
      throw oauthError(
        OAuthErrorCode.INVALID_REDIRECT_URI,
        'redirect_uris must be https or http://localhost addresses',
      );
    const grantTypes = body.grant_types;
    if (
      grantTypes !== undefined &&
      (!Array.isArray(grantTypes) ||
        !grantTypes.every((grant) =>
          ['authorization_code', 'refresh_token'].includes(String(grant)),
        ))
    )
      throw oauthError(
        OAuthErrorCode.INVALID_CLIENT_METADATA,
        'only authorization_code and refresh_token are supported',
      );
    const name =
      (typeof body.client_name === 'string' ? body.client_name.trim() : '') ||
      new URL(redirectUris[0]).hostname;
    const client = await this.clients.register(
      name.slice(0, CLIENT_NAME_MAX_LENGTH),
      redirectUris,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.status(HttpStatus.CREATED).json({
      client_id: client.id,
      client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
      client_name: client.name,
      redirect_uris: client.redirectUris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    });
  }
}
