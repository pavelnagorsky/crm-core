import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AccountCode, AccountCodePurpose, User } from '@prisma/client';
import { compare, hash } from 'bcrypt';
import { IMailerConfig } from '../../../config/interfaces/mailer-config.interface.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { EmailChangedNotification } from '../../notifications/messages/email-changed.notification.js';
import { NewEmailCodeNotification } from '../../notifications/messages/new-email-code.notification.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { UserService } from '../../user/services/user.service.js';
import { PASSWORD_HASH_ROUNDS } from '../constants/auth.constants.js';
import { ChangePasswordDto } from '../dto/change-password.dto.js';
import { RequestEmailChangeDto } from '../dto/request-email-change.dto.js';
import { ITokens } from '../interfaces/tokens.interface.js';
import { AccountCodesService } from './account-codes.service.js';
import { AccountSessionsService } from './account-sessions.service.js';

/** A signed-in person changes the password or the email. */
@Injectable()
export class AccountCredentialsService {
  private readonly logger = new Logger(AccountCredentialsService.name);
  private readonly supportEmail: string;

  constructor(
    private readonly db: DatabaseService,
    private readonly users: UserService,
    private readonly codes: AccountCodesService,
    private readonly sessions: AccountSessionsService,
    private readonly notifications: NotificationsService,
    config: ConfigService,
  ) {
    this.supportEmail =
      config.getOrThrow<IMailerConfig>('emailConfig').supportEmail;
  }

  /** Confirmed by the code of the password reset letter when it is given, otherwise by the current password. */
  async changePassword(
    userId: string,
    dto: ChangePasswordDto,
    userAgent: string | null,
  ): Promise<ITokens> {
    const user = await this.users.findById(userId);
    let code: AccountCode | null = null;
    if (dto.code)
      code = await this.codes.verify(
        userId,
        AccountCodePurpose.PASSWORD,
        dto.code,
      );
    else await this.checkPassword(user, dto.currentPassword!);
    const passwordHash = await hash(dto.password, PASSWORD_HASH_ROUNDS);
    const tokens = await this.db.$transaction(async () => {
      const current = await this.users.findLocked(userId);
      if (code) await this.codes.consume(code);
      // Another change was saved while this one was being checked.
      else if (current?.passwordHash !== user.passwordHash)
        this.wrongPassword(userId);
      // Codes asked for with the old password stop too.
      await this.codes.dropAll(userId);
      await this.users.update(userId, { passwordHash });
      return this.sessions.restart(userId, userAgent);
    });
    this.logger.log(
      `password changed: userId=${userId} by=${code ? 'CODE' : 'PASSWORD'}`,
    );
    return tokens;
  }

  /** Sends a code to the new email. The account keeps the old one until the code comes back. */
  async requestEmailChange(
    userId: string,
    { email, password }: RequestEmailChangeDto,
  ): Promise<void> {
    await this.checkPassword(await this.users.findById(userId), password);
    if (await this.users.findByEmail(email))
      throw new AppException(
        ErrorCode.EMAIL_ALREADY_IN_USE,
        HttpStatus.CONFLICT,
      );
    const code = await this.codes.issue(
      userId,
      AccountCodePurpose.EMAIL,
      email,
    );
    this.notifications.sendSecret(new NewEmailCodeNotification(email, code));
    this.logger.log(`email change requested: userId=${userId}`);
  }

  async changeEmail(userId: string, value: string): Promise<void> {
    const user = await this.users.findById(userId);
    const code = await this.codes.verify(
      userId,
      AccountCodePurpose.EMAIL,
      value,
    );
    const email = code.email!;
    await this.db.$transaction(async () => {
      await this.codes.consume(code);
      // A waiting password code went to the old email: whoever reads it must not set a password.
      await this.codes.drop(userId, AccountCodePurpose.PASSWORD);
      await this.users.changeEmail(userId, email);
      if (user.email)
        await this.notifications.enqueue(
          new EmailChangedNotification(user.email, email, this.supportEmail),
        );
    });
    this.logger.log(`email changed: userId=${userId}`);
  }

  private async checkPassword(user: User, password: string): Promise<void> {
    if (!user.passwordHash)
      throw new AppException(ErrorCode.PASSWORD_NOT_SET, HttpStatus.CONFLICT);
    if (!(await compare(password, user.passwordHash)))
      this.wrongPassword(user.id);
  }

  private wrongPassword(userId: string): never {
    this.logger.warn(`wrong current password: userId=${userId}`);
    // Not 401: the client would take it for an expired session.
    throw new AppException(
      ErrorCode.INVALID_CURRENT_PASSWORD,
      HttpStatus.BAD_REQUEST,
    );
  }
}
