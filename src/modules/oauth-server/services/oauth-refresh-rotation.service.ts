import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { AccessService } from '../../access/services/access.service.js';
import { REFRESH_RETRY_WINDOW_MS } from '../constants/oauth.constants.js';
import { OAuthErrorCode } from '../enums/oauth-error-code.enum.js';
import { OAuthTokenResponse } from '../interfaces/oauth-token-response.interface.js';
import { isConnectionLive } from '../utils/is-connection-live.js';
import { oauthError } from '../utils/oauth-error.js';
import { newSecret, sha256Hex } from '../utils/secrets.js';
import {
  checkTokenResource,
  invalidGrant,
  refreshExpiry,
} from '../utils/token-grant.js';
import { AiConnectionService } from './ai-connection.service.js';
import { McpAccessTokens } from './mcp-access-tokens.service.js';
import { McpUrls } from './mcp-urls.service.js';

/**
 * `grant_type=refresh_token`: the refresh token is replaced on every exchange. The previous one is a retry within a
 * minute; used later it is a theft and stops the connection.
 */
@Injectable()
export class OAuthRefreshRotationService {
  private readonly logger = new Logger(OAuthRefreshRotationService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly accessTokens: McpAccessTokens,
    private readonly urls: McpUrls,
    private readonly access: AccessService,
    private readonly connections: AiConnectionService,
  ) {}

  async rotate(
    body: Record<string, unknown>,
    now: Date,
  ): Promise<OAuthTokenResponse> {
    if (typeof body.refresh_token !== 'string' || !body.refresh_token)
      throw oauthError(
        OAuthErrorCode.INVALID_REQUEST,
        'refresh_token is required',
      );
    const hash = sha256Hex(body.refresh_token);
    const connection = await this.db.aiConnection.findFirst({
      where: {
        OR: [{ refreshTokenHash: hash }, { previousRefreshTokenHash: hash }],
      },
    });
    if (!connection || body.client_id !== connection.clientId)
      throw invalidGrant();
    checkTokenResource(body.resource, this.urls.publicUrl);

    if (connection.refreshTokenHash !== hash) {
      // The previous token: a retry after a lost answer or a parallel request within a minute, a theft later.
      if (
        !connection.revokedAt &&
        now.getTime() - connection.rotatedAt.getTime() > REFRESH_RETRY_WINDOW_MS
      ) {
        await this.connections.revoke(connection.id, now);
        this.logger.warn(
          `AI connection revoked: replaced refresh token used again connectionId=${connection.id}`,
        );
      }
      throw invalidGrant();
    }
    const access = await this.access.userAccess(connection.userId);
    if (
      !isConnectionLive(connection, access, now) ||
      connection.refreshExpiresAt <= now
    )
      throw invalidGrant();

    const refreshToken = newSecret();
    const { count } = await this.db.aiConnection.updateMany({
      where: { id: connection.id, refreshTokenHash: hash, revokedAt: null },
      data: {
        refreshTokenHash: sha256Hex(refreshToken),
        previousRefreshTokenHash: hash,
        rotatedAt: now,
        refreshExpiresAt: refreshExpiry(now, connection.expiresAt),
      },
    });
    // Another request replaced it a moment ago: the same as a retry, the connection stays.
    if (count !== 1) throw invalidGrant();
    return this.accessTokens.issue(connection, refreshToken, now);
  }
}
