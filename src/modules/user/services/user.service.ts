import { HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { Prisma, User } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';

@Injectable()
export class UserService {
  constructor(private readonly db: DatabaseService) {}

  async findById(
    id: string,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<User> {
    const user = await tx.user.findUnique({ where: { id } });
    if (!user)
      throw new AppException(ErrorCode.USER_NOT_FOUND, HttpStatus.NOT_FOUND);
    return user;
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

  /** Ids of users whose email contains the text, for admin searches. */
  async findIdsByEmail(search: string, take = 500): Promise<string[]> {
    const rows = await this.db.user.findMany({
      where: { email: { contains: search, mode: 'insensitive' } },
      select: { id: true },
      take,
    });
    return rows.map((row) => row.id);
  }

  create(data: Prisma.UserCreateInput): Promise<User> {
    return this.db.user.create({ data });
  }

  update(
    id: string,
    data: Prisma.UserUpdateInput,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<User> {
    return tx.user.update({ where: { id }, data });
  }

  /** The person opened the cabinet: signed in or the session was refreshed. */
  async markSeen(
    id: string,
    now = new Date(),
    tx: Prisma.TransactionClient = this.db,
  ): Promise<void> {
    await tx.user.updateMany({ where: { id }, data: { lastSeenAt: now } });
  }

  async confirmEmail(
    id: string,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<User> {
    const { count } = await tx.user.updateMany({
      where: { id, emailVerifiedAt: null },
      data: { emailVerifiedAt: new Date() },
    });
    if (count !== 1) {
      // The link is single-use: a confirmed account gets a distinct code but no session.
      const user = await tx.user.findUnique({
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
    return this.findById(id, tx);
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
  async revokeSessions(
    id: string,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<void> {
    await tx.user.update({
      where: { id },
      data: {
        sessionsRevokedAt: new Date(Math.floor(Date.now() / 1000) * 1000),
      },
    });
  }
}
