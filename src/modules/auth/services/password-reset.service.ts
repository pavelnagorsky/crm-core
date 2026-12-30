import { Injectable, Logger } from '@nestjs/common';
import { AccountCodePurpose } from '@prisma/client';
import { hash } from 'bcrypt';
import { DatabaseService } from '../../../database/database.service.js';
import { AccessService } from '../../access/services/access.service.js';
import { ResetPasswordNotification } from '../../notifications/messages/reset-password.notification.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { UserService } from '../../user/services/user.service.js';
import { PASSWORD_HASH_ROUNDS } from '../constants/auth.constants.js';
import { ResetPasswordRequestDto } from '../dto/reset-password-request.dto.js';
import { ResetPasswordDto } from '../dto/reset-password.dto.js';
import { AccountCodesService } from './account-codes.service.js';

/** «Забыли пароль?» of the sign-in page: the person is not signed in and signs in after it. */
@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly users: UserService,
    private readonly notifications: NotificationsService,
    private readonly access: AccessService,
    private readonly codes: AccountCodesService,
  ) {}

  async request(dto: ResetPasswordRequestDto): Promise<void> {
    const user = await this.users.findByEmail(dto.email);
    if (!user) {
      this.logger.log('password reset request skipped: reason=USER_NOT_FOUND');
      return;
    }
    const code = await this.codes.issue(user.id, AccountCodePurpose.PASSWORD);
    this.notifications.sendSecret(
      new ResetPasswordNotification(user.email!, code),
    );
    this.logger.log(`password reset email sent: userId=${user.id}`);
  }

  async reset(dto: ResetPasswordDto): Promise<void> {
    const user = await this.users.findByEmail(dto.email);
    if (!user) this.codes.invalid(AccountCodePurpose.PASSWORD);
    const record = await this.codes.verify(
      user.id,
      AccountCodePurpose.PASSWORD,
      dto.code,
    );
    const passwordHash = await hash(dto.password, PASSWORD_HASH_ROUNDS);
    await this.db.$transaction(async () => {
      await this.codes.consume(record);
      await this.codes.dropAll(user.id);
      // The code came by email, so the reset also proves ownership of the address.
      await this.users.update(user.id, {
        passwordHash,
        emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
      });
      await this.db.refreshToken.deleteMany({ where: { userId: user.id } });
      await this.users.revokeSessions(user.id);
    });
    await this.access.invalidateUsers([user.id]);
    this.logger.log(`password reset success: userId=${user.id}`);
  }
}
