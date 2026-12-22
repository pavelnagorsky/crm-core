import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  AiAccessLevel,
  AiConnection,
  AiConnectionKind,
  OAuthAuthorizationRequest,
  UserRole,
} from '@prisma/client';
import { IMcpConfig } from '../../../config/interfaces/mcp-config.interface.js';
import { DatabaseService } from '../../../database/database.service.js';
import { withTransactionRetry } from '../../../shared/database/transaction-retry.js';
import { AccessService } from '../../access/services/access.service.js';
import { UserService } from '../../user/services/user.service.js';
import {
  BRAND_ACCESS_TOKEN_TTL_S,
  PLATFORM_ACCESS_TOKEN_TTL_S,
  PLATFORM_CONNECTION_LIFE_MS,
  REFRESH_RETRY_WINDOW_MS,
  REFRESH_TOKEN_TTL_MS,
} from '../constants/oauth.constants.js';
import { OAuthErrorCode } from '../enums/oauth-error-code.enum.js';
import { ConnectionChoice } from '../interfaces/connection-choice.interface.js';
import { McpAccessTokenPayload } from '../interfaces/mcp-access-token-payload.interface.js';
import { OAuthTokenResponse } from '../interfaces/oauth-token-response.interface.js';
import { isConnectionLive } from '../utils/is-connection-live.js';
import { normalizeResource } from '../utils/normalize-resource.js';
import { oauthError } from '../utils/oauth-error.js';
import { verifyPkceS256 } from '../utils/pkce.js';
import { redirectHost } from '../utils/redirect-url.js';
import { newSecret, sha256Hex } from '../utils/secrets.js';
import { AiConnectionMailService } from './ai-connection-mail.service.js';
import { AiConnectionService } from './ai-connection.service.js';
import { McpUrls } from './mcp-urls.service.js';

const invalidGrant = () => oauthError(OAuthErrorCode.INVALID_GRANT);

function parseChoice(value: unknown): ConnectionChoice | null {
  if (!value || typeof value !== 'object') return null;
  const choice = value as Partial<ConnectionChoice>;
  if (
    !Object.values(AiConnectionKind).includes(
      choice.kind as AiConnectionKind,
    ) ||
    !Object.values(AiAccessLevel).includes(choice.level as AiAccessLevel) ||
    !Array.isArray(choice.locationIds)
  )
    return null;
  if (choice.kind === AiConnectionKind.BRAND && !choice.brandId) return null;
  return choice as ConnectionChoice;
}

/**
 * The token endpoint (`POST /oauth/token`): the code after «Разрешить» becomes a connection with its first tokens;
 * a refresh token is replaced on every exchange. A replayed code or a refresh token stolen and used after its
 * replacement stops the connection.
 */
@Injectable()
export class OAuthTokenService {
  private readonly logger = new Logger(OAuthTokenService.name);
  private readonly secret: string;

  constructor(
    private readonly db: DatabaseService,
    private readonly jwt: JwtService,
    private readonly urls: McpUrls,
    private readonly access: AccessService,
    private readonly users: UserService,
    private readonly connections: AiConnectionService,
    private readonly mail: AiConnectionMailService,
    config: ConfigService,
  ) {
    this.secret = config.getOrThrow<IMcpConfig>('mcp').accessTokenSecret;
  }

  async exchange(
    body: Record<string, unknown>,
    now = new Date(),
  ): Promise<OAuthTokenResponse> {
    if (body.grant_type === 'authorization_code')
      return this.exchangeCode(body, now);
    if (body.grant_type === 'refresh_token') return this.refresh(body, now);
    throw oauthError(OAuthErrorCode.UNSUPPORTED_GRANT_TYPE);
  }

  private async exchangeCode(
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
    this.checkResource(body.resource, request.resource);
    if (!verifyPkceS256(body.code_verifier, request.codeChallenge))
      throw invalidGrant();
    const choice = parseChoice(request.choice);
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
            refreshExpiresAt: this.refreshExpiry(now, expiresAt),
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
    return this.tokens(created.connection, refreshToken, now);
  }

  private async refresh(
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
    this.checkResource(body.resource, this.urls.publicUrl);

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
        refreshExpiresAt: this.refreshExpiry(now, connection.expiresAt),
      },
    });
    // Another request replaced it a moment ago: the same as a retry, the connection stays.
    if (count !== 1) throw invalidGrant();
    return this.tokens(connection, refreshToken, now);
  }

  /** A code exchanged again: the connection made by its first exchange is revoked. */
  private async replayed(request: OAuthAuthorizationRequest): Promise<void> {
    this.logger.warn(
      `authorization code replayed: requestId=${request.id} connectionId=${request.connectionId ?? '-'}`,
    );
    if (request.connectionId)
      await this.connections.revoke(request.connectionId);
  }

  /** `resource` is optional on the token endpoint; when sent it must name this server. */
  private checkResource(value: unknown, expected: string): void {
    if (value === undefined) return;
    if (normalizeResource(value) !== expected)
      throw oauthError(
        OAuthErrorCode.INVALID_TARGET,
        'resource is not this server',
      );
  }

  private refreshExpiry(now: Date, expiresAt: Date | null): Date {
    const sliding = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);
    return expiresAt && expiresAt < sliding ? expiresAt : sliding;
  }

  private async tokens(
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
}
