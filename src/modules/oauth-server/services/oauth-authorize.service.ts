import { Injectable } from '@nestjs/common';
import { OAuthClientKind } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import regularExpressions from '../../../shared/regular-expressions.js';
import {
  AUTHORIZATION_REQUEST_TTL_MS,
  STATE_MAX_LENGTH,
} from '../constants/oauth.constants.js';
import { OAuthErrorCode } from '../enums/oauth-error-code.enum.js';
import { normalizeResource } from '../utils/normalize-resource.js';
import { redirectWithParams } from '../utils/redirect-url.js';
import { McpUrls } from './mcp-urls.service.js';
import { OAuthClientService } from './oauth-client.service.js';

/**
 * Start of a connection (`GET /oauth/authorize`). A bad client or redirect address goes to our consent screen with an
 * error. Other errors go back to a CIMD program (its redirect address is its own, checked by its document); a DCR
 * program goes to our screen too, or anyone who registered an address would get an open redirect from our domain.
 */
@Injectable()
export class OAuthAuthorizeService {
  constructor(
    private readonly db: DatabaseService,
    private readonly clients: OAuthClientService,
    private readonly urls: McpUrls,
  ) {}

  /** Where the browser goes next. */
  async authorize(
    query: Record<string, unknown>,
    now = new Date(),
  ): Promise<string> {
    const client = await this.clients.resolve(query.client_id);
    const redirectUri = query.redirect_uri;
    if (
      !client ||
      typeof redirectUri !== 'string' ||
      !client.redirectUris.includes(redirectUri)
    )
      return this.urls.consentError();

    const state = typeof query.state === 'string' ? query.state : undefined;
    const fail = (error: OAuthErrorCode, description: string) =>
      client.kind === OAuthClientKind.CIMD
        ? redirectWithParams(redirectUri, {
            error,
            error_description: description,
            state,
            iss: this.urls.publicUrl,
          })
        : this.urls.consentError();

    if (query.response_type !== 'code')
      return fail(
        OAuthErrorCode.UNSUPPORTED_RESPONSE_TYPE,
        'response_type must be code',
      );
    if (state !== undefined && state.length > STATE_MAX_LENGTH)
      return fail(OAuthErrorCode.INVALID_REQUEST, 'state is too long');
    const challenge = query.code_challenge;
    if (
      typeof challenge !== 'string' ||
      !regularExpressions.pkceValue.test(challenge) ||
      query.code_challenge_method !== 'S256'
    )
      return fail(
        OAuthErrorCode.INVALID_REQUEST,
        'PKCE with code_challenge_method S256 is required',
      );
    // MCP clients send `resource`; an older one without it gets a token for this server anyway.
    const resource =
      query.resource === undefined
        ? this.urls.publicUrl
        : normalizeResource(query.resource);
    if (resource !== this.urls.publicUrl)
      return fail(OAuthErrorCode.INVALID_TARGET, 'resource is not this server');

    const request = await this.db.oAuthAuthorizationRequest.create({
      data: {
        clientId: client.id,
        clientName: client.name,
        clientKind: client.kind,
        redirectUri,
        state: state ?? null,
        codeChallenge: challenge,
        resource,
        expiresAt: new Date(now.getTime() + AUTHORIZATION_REQUEST_TTL_MS),
      },
    });
    return this.urls.consentScreen(request.id);
  }
}
