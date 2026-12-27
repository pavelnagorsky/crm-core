import { Injectable } from '@nestjs/common';
import { Prisma, SignInMethod, UserSignIn } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { UserService } from '../../user/services/user.service.js';
import {
  SIGN_IN_RETENTION_MS,
  SIGN_IN_USER_AGENT_MAX_LENGTH,
} from '../constants/sign-in.constants.js';

/** Owns UserSignIn: how and when a person entered the cabinet, for 90 days. A token refresh is not a sign-in. */
@Injectable()
export class UserSignInsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly users: UserService,
  ) {}

  async record(
    userId: string,
    method: SignInMethod,
    userAgent: string | null,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<void> {
    await tx.userSignIn.create({
      data: {
        userId,
        method,
        userAgent: userAgent?.slice(0, SIGN_IN_USER_AGENT_MAX_LENGTH) ?? null,
      },
    });
    await this.users.markSeen(userId, new Date(), tx);
  }

  /** Sign-ins of the person within the retention time, the newest first. */
  async history(
    userId: string,
    page: number,
    pageSize: number,
    now = new Date(),
  ): Promise<{ items: UserSignIn[]; totalItems: number }> {
    const where = {
      userId,
      createdAt: { gte: new Date(now.getTime() - SIGN_IN_RETENTION_MS) },
    };
    const [items, totalItems] = await Promise.all([
      this.db.userSignIn.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.db.userSignIn.count({ where }),
    ]);
    return { items, totalItems };
  }

  async purgeExpired(now = new Date()): Promise<number> {
    const { count } = await this.db.userSignIn.deleteMany({
      where: {
        createdAt: { lt: new Date(now.getTime() - SIGN_IN_RETENTION_MS) },
      },
    });
    return count;
  }
}
