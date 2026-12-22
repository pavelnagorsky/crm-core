import { Injectable, Logger } from '@nestjs/common';
import {
  AiAccessLevel,
  AiConnectionKind,
  OAuthAuthorizationRequest,
  UserRole,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { withTransactionRetry } from '../../../shared/database/transactions/transaction-retry.js';
import { AccessService } from '../../access/services/access.service.js';
import { UserService } from '../../user/services/user.service.js';
import { PLATFORM_CONNECTION_LIFE_MS } from '../constants/oauth.constants.js';
import { OAuthErrorCode } from '../enums/oauth-error-code.enum.js';
import { OAuthTokenResponse } from '../interfaces/oauth-token-response.interface.js';
import { oauthError } from '../utils/oauth-error.js';
import { parseConnectionChoice } from '../utils/parse-connection-choice.js';
import { verifyPkceS256 } from '../utils/pkce.js';
import { redirectHost } from '../utils/redirect-url.js';
import { newSecret, sha256Hex } from '../utils/secrets.js';
import {
  checkTokenResource,
  invalidGrant,
  refreshExpiry,
} from '../utils/token-grant.js';
import { AiConnectionMailService } from './ai-connection-mail.service.js';
import { AiConnectionService } from './ai-connection.service.js';
import { McpAccessTokens } from './mcp-access-tokens.service.js';

/**
 * `grant_type=authorization_code`: the code after «Разрешить» becomes a connection with its first tokens. The code
 * is single use; a replayed code stops the connection its first exchange made.
 */
@Injectable()
export class OAuthCodeExchangeService {
  private readonly logger = new Logger(OAuthCodeExchangeService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly accessTokens: McpAccessTokens,
    private readonly access: AccessService,
    private readonly users: UserService,
    private readonly connections: AiConnectionService,
    private readonly mail: AiConnectionMailService,
  ) {}

  async exchange(
    body: Record<string, unknown>,
    now: Date,
  ): Promise<OAuthTokenResponse> {
    if (typeof body.code !== 'string' || !body.code)
      throw oauthError(OAuthErrorCode.INVALID_REQUEST, 'code is required');
    const codeHash = sha256Hex(body.code);
    const request = await this.db.oAuthAuthorizationRequest.findUnique({
      where: { codeHash },
    });
    if (!request) throw invalidGrant();
    if (request.consumedAt) {
      await this.replayed(request);
      throw invalidGrant();
    }
    if (request.expiresAt <= now) throw invalidGrant();
    if (body.client_id !== request.clientId) throw invalidGrant();
    if (body.redirect_uri !== request.redirectUri) throw invalidGrant();
    checkTokenResource(body.resource, request.resource);
    if (!verifyPkceS256(body.code_verifier, request.codeChallenge))
      throw invalidGrant();
    const choice = parseConnectionChoice(request.choice);
    if (!choice || !request.userId) throw invalidGrant();
    const userId = request.userId;
    if (choice.kind === AiConnectionKind.PLATFORM) {
      const access = await this.access.userAccess(userId);
      if (access?.role !== UserRole.ADMIN) throw invalidGrant();
    }
    const email =
      choice.kind === AiConnectionKind.PLATFORM
        ? (await this.users.findById(userId)).email
        : null;

    const refreshToken = newSecret();
    const created = await withTransactionRetry('oauth-code-exchange', () =>
      this.db.$transaction(async (tx) => {
        const consumed = await tx.oAuthAuthorizationRequest.updateMany({
          where: { id: request.id, consumedAt: null, expiresAt: { gt: now } },
          data: { consumedAt: now },
        });
        if (consumed.count !== 1) return null;
        // Connecting the same program again replaces the person's previous connection to the same brand.
        const previous = await tx.aiConnection.findMany({
          where: {
            userId,
            clientId: request.clientId,
            kind: choice.kind,
            brandId: choice.brandId,
            revokedAt: null,
          },
          select: { id: true },
        });
        if (previous.length)
          await tx.aiConnection.updateMany({
            where: { id: { in: previous.map((row) => row.id) } },
            data: { revokedAt: now },
          });
        const expiresAt =
          choice.kind === AiConnectionKind.PLATFORM
            ? new Date(now.getTime() + PLATFORM_CONNECTION_LIFE_MS)
            : null;
        const connection = await tx.aiConnection.create({
          data: {
            userId,
            kind: choice.kind,
            brandId: choice.brandId,
            level:
              choice.kind === AiConnectionKind.PLATFORM
                ? AiAccessLevel.WRITE
                : choice.level,
            clientId: request.clientId,
            clientName: request.clientName,
            redirectHost: redirectHost(request.redirectUri),
            refreshTokenHash: sha256Hex(refreshToken),
            rotatedAt: now,
            refreshExpiresAt: refreshExpiry(now, expiresAt),
            expiresAt,
            createdAt: now,
            locations: {
              create: choice.locationIds.map((locationId) => ({ locationId })),
            },
          },
        });
        await tx.oAuthAuthorizationRequest.update({
          where: { id: request.id },
          data: { connectionId: connection.id },
        });
        if (email)
          await this.mail.platformConnected(email, request.clientName, now, tx);
        return { connection, previousIds: previous.map((row) => row.id) };
      }),
    );
    if (!created) {
      const current = await this.db.oAuthAuthorizationRequest.findUnique({
        where: { id: request.id },
      });
      if (current?.consumedAt) await this.replayed(current);
      throw invalidGrant();
    }
    await this.connections.dropCache(created.previousIds);
    this.logger.log(
      `AI connection created: connectionId=${created.connection.id} kind=${created.connection.kind} userId=${userId} clientId=${request.clientId}`,
    );
    return this.accessTokens.issue(created.connection, refreshToken, now);
  }

  /** A code exchanged again: the connection made by its first exchange is revoked. */
  private async replayed(request: OAuthAuthorizationRequest): Promise<void> {
    this.logger.warn(
      `authorization code replayed: requestId=${request.id} connectionId=${request.connectionId ?? '-'}`,
    );
    if (request.connectionId)
      await this.connections.revoke(request.connectionId);
  }
}
