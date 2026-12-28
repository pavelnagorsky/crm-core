import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { User } from '@prisma/client';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AccessService } from '../../access/services/access.service.js';
import { PasswordHelpNotification } from '../../notifications/messages/password-help.notification.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { UserService } from '../../user/services/user.service.js';
import { AuthService } from './auth.service.js';

/** What the platform administrator may do with someone else's account. */
@Injectable()
export class AccountAdminService {
  private readonly logger = new Logger(AccountAdminService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly users: UserService,
    private readonly auth: AuthService,
    private readonly access: AccessService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
  ) {}

  /** Signs the person out everywhere; the Telegram and AI connections stop working too. */
  async endSessions(userId: string): Promise<void> {
    await this.users.findById(userId);
    await this.db.$transaction(async (tx) => {
      await tx.refreshToken.deleteMany({ where: { userId } });
      await this.users.revokeSessions(userId, tx);
    });
    await this.access.invalidateUsers([userId]);
  }

  /** The same letter and the same minute limit as the «send again» of the sign-in page. */
  async resendConfirmation(userId: string): Promise<void> {
    const user = await this.withEmail(userId);
    if (user.emailVerifiedAt)
      throw new AppException(
        ErrorCode.EMAIL_ALREADY_CONFIRMED,
        HttpStatus.CONFLICT,
      );
    await this.auth.resendConfirmationEmail({ email: user.email });
  }

  /** A link to the password reset page: the person asks for the code there, the administrator never sees it. */
  async sendPasswordHelp(userId: string): Promise<void> {
    const { email } = await this.withEmail(userId);
    const { domain } = this.config.get<IFrontendConfig>('frontend')!;
    await this.notifications.enqueue(
      new PasswordHelpNotification(
        email,
        `${domain}/auth/forgot-password?email=${encodeURIComponent(email)}`,
      ),
    );
    this.logger.log(`password help queued: userId=${userId}`);
  }

  private async withEmail(userId: string): Promise<User & { email: string }> {
    const user = await this.users.findById(userId);
    const { email } = user;
    if (!email)
      throw new AppException(ErrorCode.USER_HAS_NO_EMAIL, HttpStatus.CONFLICT);
    return { ...user, email };
  }
}
