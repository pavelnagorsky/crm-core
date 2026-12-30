import { Injectable, Logger } from '@nestjs/common';
import { REFRESH_TOKEN_TTL_MS } from '../../../config/token-expiration.config.js';
import { DatabaseService } from '../../../database/database.service.js';
import {
  afterCommit,
  requireTransaction,
} from '../../../shared/database/transactions/transaction-context.js';
import { AccessService } from '../../access/services/access.service.js';
import { UserService } from '../../user/services/user.service.js';
import { AccountSession } from '../interfaces/account-session.interface.js';
import { ITokens } from '../interfaces/tokens.interface.js';
import { hashRefreshToken } from '../utils/hash-refresh-token.js';
import { AuthService } from './auth.service.js';

/** Browsers where the person is signed in. */
@Injectable()
export class AccountSessionsService {
  private readonly logger = new Logger(AccountSessionsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
    private readonly users: UserService,
    private readonly access: AccessService,
  ) {}

  /** This browser first, then the latest active. */
  async list(
    userId: string,
    refreshToken: string | undefined,
  ): Promise<AccountSession[]> {
    const rows = await this.db.refreshToken.findMany({
      where: { userId, expiryDate: { gt: new Date() } },
      orderBy: { expiryDate: 'desc' },
    });
    const currentHash = refreshToken ? hashRefreshToken(refreshToken) : null;
    const sessions = rows.map((row) => ({
      id: row.id,
      userAgent: row.userAgent,
      // A refresh replaces the row, so its creation is the last activity.
      lastActiveAt: new Date(row.expiryDate.getTime() - REFRESH_TOKEN_TTL_MS),
      current: row.tokenHash === currentHash,
    }));
    return [
      ...sessions.filter((session) => session.current),
      ...sessions.filter((session) => !session.current),
    ];
  }

  /** «Выйти на других устройствах»: only browsers, the Telegram and the AI agents go on. */
  async endOthers(userId: string, userAgent: string | null): Promise<ITokens> {
    const tokens = await this.db.$transaction(async () => {
      await this.users.signOut(userId);
      return this.replaceAll(userId, userAgent);
    });
    this.logger.log(`other sessions ended: userId=${userId}`);
    return tokens;
  }

  /** After a new password: everything opened with the old one stops, this browser gets new tokens. */
  async restart(userId: string, userAgent: string | null): Promise<ITokens> {
    requireTransaction();
    await this.users.revokeSessions(userId);
    return this.replaceAll(userId, userAgent);
  }

  private async replaceAll(
    userId: string,
    userAgent: string | null,
  ): Promise<ITokens> {
    await this.db.refreshToken.deleteMany({ where: { userId } });
    await afterCommit(() => this.access.invalidateUsers([userId]));
    return this.auth.issueTokens(await this.users.findById(userId), userAgent);
  }
}
