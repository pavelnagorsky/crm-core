import { HttpStatus, Injectable } from '@nestjs/common';
import { OAuthAuthorizationRequest, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AUTHORIZATION_CODE_TTL_MS } from '../constants/oauth.constants.js';
import { OAuthErrorCode } from '../enums/oauth-error-code.enum.js';
import { ConnectionChoice } from '../interfaces/connection-choice.interface.js';
import { ConsentRequestLookup } from '../interfaces/consent-request-lookup.interface.js';
import { redirectWithParams } from '../utils/redirect-url.js';
import { newSecret, sha256Hex } from '../utils/secrets.js';
import { McpUrls } from './mcp-urls.service.js';

const requestExpired = () =>
  new AppException(ErrorCode.AI_CONNECTION_REQUEST_EXPIRED, HttpStatus.GONE);

/**
 * The consent screen's side of a started connection. The account that approves owns the connection; the code
 * issued on «Разрешить» lives 60 seconds. The connection itself is made when the program exchanges the code.
 */
@Injectable()
export class OAuthConsentService {
  constructor(
    private readonly db: DatabaseService,
    private readonly urls: McpUrls,
  ) {}

  /**
   * The request if it is still open, with the way back to the program. Reading binds nothing: «Войти другим
   * аккаунтом» must keep the request alive. The account that presses «Разрешить» owns the connection.
   */
  async open(requestId: string, now = new Date()): Promise<ConsentRequestLookup> {
    const request = await this.db.oAuthAuthorizationRequest.findUnique({
      where: { id: requestId },
    });
    if (!request) return { request: null, denyUrl: null };
    return {
      request: this.isOpen(request, now) ? request : null,
      denyUrl: request.codeHash ? null : this.denyUrl(request),
    };
  }

  /** Saves the choice and issues the code; the answer is the program's redirect address with it. */
  async approve(
    requestId: string,
    userId: string,
    choice: ConnectionChoice,
    now = new Date(),
  ): Promise<string> {
    const request = await this.db.oAuthAuthorizationRequest.findUnique({
      where: { id: requestId },
    });
    if (!request || !this.isOpen(request, now)) throw requestExpired();
    const code = newSecret();
    const { count } = await this.db.oAuthAuthorizationRequest.updateMany({
      where: {
        id: requestId,
        codeHash: null,
        consumedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        userId,
        choice: choice as unknown as Prisma.InputJsonValue,
        codeHash: sha256Hex(code),
        expiresAt: new Date(now.getTime() + AUTHORIZATION_CODE_TTL_MS),
      },
    });
    if (!count) throw requestExpired();
    return redirectWithParams(request.redirectUri, {
      code,
      state: request.state,
      iss: this.urls.publicUrl,
    });
  }

  /** «Отмена»: the request is deleted, the program gets `access_denied`. */
  async deny(requestId: string): Promise<string> {
    const request = await this.db.oAuthAuthorizationRequest.findUnique({
      where: { id: requestId },
    });
    if (!request || request.codeHash) throw requestExpired();
    await this.db.oAuthAuthorizationRequest.deleteMany({
      where: { id: requestId, codeHash: null },
    });
    return this.denyUrl(request);
  }

  private isOpen(request: OAuthAuthorizationRequest, now: Date): boolean {
    return (
      !request.codeHash &&
      !request.consumedAt &&
      request.expiresAt.getTime() > now.getTime()
    );
  }

  private denyUrl(request: OAuthAuthorizationRequest): string {
    return redirectWithParams(request.redirectUri, {
      error: OAuthErrorCode.ACCESS_DENIED,
      state: request.state,
      iss: this.urls.publicUrl,
    });
  }
}
