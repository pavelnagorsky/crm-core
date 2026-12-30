import { HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { Prisma, User } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { isUniqueViolationOf } from '../../../shared/database/errors/unique-violation.js';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { UpdateUserDto } from '../dto/update-user.dto.js';

@Injectable()
export class UserService {
  constructor(private readonly db: DatabaseService) {}

  async findById(id: string): Promise<User> {
    const user = await this.db.user.findUnique({ where: { id } });
    if (!user)
      throw new AppException(ErrorCode.USER_NOT_FOUND, HttpStatus.NOT_FOUND);
    return user;
  }

  /**
   * The person locked until the end of the transaction. Everything that opens or ends sessions takes this lock first:
   * otherwise a session opened at the same moment would outlive the end of all sessions.
   */
  async findLocked(id: string): Promise<User | null> {
    await requireTransaction()
      .$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${id} FOR UPDATE`;
    return this.db.user.findUnique({ where: { id } });
  }

  findByEmail(email: string): Promise<User | null> {
    return this.db.user.findFirst({ where: { email } });
  }

  findByPhone(phone: string): Promise<User | null> {
    return this.db.user.findFirst({ where: { phone } });
  }

  async findAccessParticipants(userIds: string[]) {
    if (!userIds.length) return [];
    return this.db.user.findMany({
      where: { id: { in: [...new Set(userIds)] } },
      select: { id: true, firstName: true, lastName: true, email: true },
    });
  }

  /** Users with a confirmed email: billing notices go only to them. */
  async findVerifiedContacts(userIds: string[]) {
    if (!userIds.length) return [];
    return this.db.user.findMany({
      where: {
        id: { in: [...new Set(userIds)] },
        email: { not: null },
        emailVerifiedAt: { not: null },
      },
      select: { id: true, firstName: true, lastName: true, email: true },
    });
  }

  create(data: Prisma.UserCreateInput): Promise<User> {
    return this.db.user.create({ data });
  }

  update(id: string, data: Prisma.UserUpdateInput): Promise<User> {
    return this.db.user.update({ where: { id }, data });
  }

  /** Own contacts. A new phone is not confirmed yet; an account has its own phone, no two share one. */
  async updateProfile(id: string, dto: UpdateUserDto): Promise<User> {
    const { phone } = await this.findById(id);
    const phoneChanged = dto.phone !== undefined && dto.phone !== phone;
    try {
      return await this.update(id, {
        ...dto,
        ...(phoneChanged && { phoneVerifiedAt: null }),
      });
    } catch (error) {
      if (isUniqueViolationOf(error, 'phone', 'User_phone_key'))
        throw new AppException(
          ErrorCode.PHONE_ALREADY_IN_USE,
          HttpStatus.CONFLICT,
        );
      throw error;
    }
  }

  /** The email was proven by a code sent to it. */
  async changeEmail(id: string, email: string): Promise<void> {
    try {
      await this.update(id, { email, emailVerifiedAt: new Date() });
    } catch (error) {
      if (isUniqueViolationOf(error, 'email', 'User_email_key'))
        throw new AppException(
          ErrorCode.EMAIL_ALREADY_IN_USE,
          HttpStatus.CONFLICT,
        );
      throw error;
    }
  }

  /** The person opened the cabinet: signed in or the session was refreshed. */
  async markSeen(id: string, now = new Date()): Promise<void> {
    await this.db.user.updateMany({ where: { id }, data: { lastSeenAt: now } });
  }

  async confirmEmail(id: string): Promise<User> {
    const { count } = await this.db.user.updateMany({
      where: { id, emailVerifiedAt: null },
      data: { emailVerifiedAt: new Date() },
    });
    if (count !== 1) {
      // The link is single-use: a confirmed account gets a distinct code but no session.
      const user = await this.db.user.findUnique({
        where: { id },
        select: { emailVerifiedAt: true },
      });
      if (user?.emailVerifiedAt)
        throw new AppException(
          ErrorCode.EMAIL_ALREADY_CONFIRMED,
          HttpStatus.CONFLICT,
        );
      throw new UnauthorizedException();
    }
    return this.findById(id);
  }

  /**
   * Confirms the email of an unconfirmed account through a provider that verified it.
   * Drops the password: anyone could have set it before the address was proven.
   * Returns false when the email was already confirmed.
   */
  async confirmEmailByProvider(id: string): Promise<boolean> {
    const { count } = await this.db.user.updateMany({
      where: { id, emailVerifiedAt: null },
      data: { emailVerifiedAt: new Date(), passwordHash: null },
    });
    return count === 1;
  }

  /** Records a confirmation email send for an unconfirmed user unless one was sent after `cutoff`. */
  async claimEmailConfirmationSend(id: string, cutoff: Date): Promise<boolean> {
    const { count } = await this.db.user.updateMany({
      where: {
        id,
        emailVerifiedAt: null,
        OR: [
          { emailConfirmationSentAt: null },
          { emailConfirmationSentAt: { lte: cutoff } },
        ],
      },
      data: { emailConfirmationSentAt: new Date() },
    });
    return count === 1;
  }

  /**
   * Rejects every access token issued before now. Whole seconds, like the token `iat`, so a token issued right
   * after the revocation in the same second stays valid. Invalidate the user's access cache after the commit.
   */
  async revokeSessions(id: string): Promise<void> {
    await this.db.user.update({
      where: { id },
      data: { sessionsRevokedAt: currentSecond() },
    });
  }

  /** The same for the cabinet only: the Telegram and the AI agents of the person go on. */
  async signOut(id: string): Promise<void> {
    await this.db.user.update({
      where: { id },
      data: { signedOutAt: currentSecond() },
    });
  }
}

function currentSecond(): Date {
  return new Date(Math.floor(Date.now() / 1000) * 1000);
}
