import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AccountCode, AccountCodePurpose } from '@prisma/client';
import { compare, hash } from 'bcrypt';
import { randomInt } from 'crypto';
import {
  ACCOUNT_CODE_MAX_ATTEMPTS,
  ACCOUNT_CODE_RESEND_COOLDOWN_SECONDS,
  ACCOUNT_CODE_TTL_MINUTES,
} from '../../../config/token-expiration.config.js';
import { DatabaseService } from '../../../database/database.service.js';
import { isUniqueViolationOf } from '../../../shared/database/errors/unique-violation.js';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { PASSWORD_HASH_ROUNDS } from '../constants/auth.constants.js';

/** Six digits sent by email: one waiting code per person and purpose, a new one replaces it. */
@Injectable()
export class AccountCodesService {
  private readonly logger = new Logger(AccountCodesService.name);

  constructor(private readonly db: DatabaseService) {}

  /** The code to send. `email` is the new email of an EMAIL code. */
  async issue(
    userId: string,
    purpose: AccountCodePurpose,
    email: string | null = null,
  ): Promise<string> {
    const cutoff = new Date(
      Date.now() - ACCOUNT_CODE_RESEND_COOLDOWN_SECONDS * 1000,
    );
    const existing = await this.find(userId, purpose);
    if (existing && existing.createdAt > cutoff) this.resendTooSoon(purpose);
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const data = {
      codeHash: await hash(code, PASSWORD_HASH_ROUNDS),
      email,
      expiresAt: new Date(Date.now() + ACCOUNT_CODE_TTL_MINUTES * 60_000),
      failedAttempts: 0,
      createdAt: new Date(),
    };
    if (existing) {
      const { count } = await this.db.accountCode.updateMany({
        where: { userId, purpose, createdAt: { lte: cutoff } },
        data,
      });
      if (count !== 1) this.resendTooSoon(purpose);
      return code;
    }
    try {
      await this.db.accountCode.create({ data: { userId, purpose, ...data } });
    } catch (error) {
      if (
        isUniqueViolationOf(error, 'purpose', 'AccountCode_userId_purpose_key')
      )
        this.resendTooSoon(purpose);
      throw error;
    }
    return code;
  }

  /** Checks the code and counts a wrong guess. The code still waits: `consume` it with the change it confirms. */
  async verify(
    userId: string,
    purpose: AccountCodePurpose,
    code: string,
  ): Promise<AccountCode> {
    const record = await this.find(userId, purpose);
    if (
      !record ||
      record.expiresAt <= new Date() ||
      record.failedAttempts >= ACCOUNT_CODE_MAX_ATTEMPTS
    )
      this.invalid(purpose);
    if (!(await compare(code, record.codeHash))) {
      await this.db.accountCode.updateMany({
        where: {
          id: record.id,
          codeHash: record.codeHash,
          failedAttempts: { lt: ACCOUNT_CODE_MAX_ATTEMPTS },
        },
        data: { failedAttempts: { increment: 1 } },
      });
      this.invalid(purpose);
    }
    return record;
  }

  /** Uses this exact code once: a simultaneous use or a newer code makes it invalid. */
  async consume(record: AccountCode): Promise<void> {
    requireTransaction();
    const { count } = await this.db.accountCode.deleteMany({
      where: {
        id: record.id,
        codeHash: record.codeHash,
        expiresAt: { gt: new Date() },
        failedAttempts: { lt: ACCOUNT_CODE_MAX_ATTEMPTS },
      },
    });
    if (count !== 1) this.invalid(record.purpose);
  }

  /** The waiting code stops working. */
  async drop(userId: string, purpose: AccountCodePurpose): Promise<void> {
    await this.db.accountCode.deleteMany({ where: { userId, purpose } });
  }

  /** After a new password: a waiting change of the email could belong to someone who knew the old one. */
  async dropAll(userId: string): Promise<void> {
    await this.db.accountCode.deleteMany({ where: { userId } });
  }

  /** For an unknown account: the same answer as for a wrong code. */
  invalid(purpose: AccountCodePurpose): never {
    this.logger.warn(`account code rejected: purpose=${purpose}`);
    throw new AppException(
      ErrorCode.INVALID_RESET_CODE,
      HttpStatus.BAD_REQUEST,
    );
  }

  private find(
    userId: string,
    purpose: AccountCodePurpose,
  ): Promise<AccountCode | null> {
    return this.db.accountCode.findUnique({
      where: { userId_purpose: { userId, purpose } },
    });
  }

  private resendTooSoon(purpose: AccountCodePurpose): never {
    this.logger.warn(`account code resend too soon: purpose=${purpose}`);
    throw new AppException(
      ErrorCode.RESET_CODE_RESEND_TOO_SOON,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
