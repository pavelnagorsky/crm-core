import { Injectable } from '@nestjs/common';
import { OAuthErrorCode } from '../enums/oauth-error-code.enum.js';
import { OAuthTokenResponse } from '../interfaces/oauth-token-response.interface.js';
import { oauthError } from '../utils/oauth-error.js';
import { OAuthCodeExchangeService } from './oauth-code-exchange.service.js';
import { OAuthRefreshRotationService } from './oauth-refresh-rotation.service.js';

/** The token endpoint (`POST /oauth/token`): picks the grant. */
@Injectable()
export class OAuthTokenService {
  constructor(
    private readonly codes: OAuthCodeExchangeService,
    private readonly refreshes: OAuthRefreshRotationService,
  ) {}

  async exchange(
    body: Record<string, unknown>,
    now = new Date(),
  ): Promise<OAuthTokenResponse> {
    if (body.grant_type === 'authorization_code')
      return this.codes.exchange(body, now);
    if (body.grant_type === 'refresh_token')
      return this.refreshes.rotate(body, now);
    throw oauthError(OAuthErrorCode.UNSUPPORTED_GRANT_TYPE);
  }
}
