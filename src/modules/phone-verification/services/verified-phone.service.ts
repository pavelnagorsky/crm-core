import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { subMonths } from 'date-fns';
import { DatabaseService } from '../../../database/database.service.js';
import { PHONE_VALID_MONTHS } from '../constants/phone-verification.constants.js';

/** Owns VerifiedPhone: a number, not a client, is verified for the whole platform. */
@Injectable()
export class VerifiedPhoneService {
  constructor(private readonly db: DatabaseService) {}

  async isVerified(
    phone: string,
    tx: Prisma.TransactionClient,
    now = new Date(),
  ): Promise<boolean> {
    const found = await tx.verifiedPhone.findUnique({ where: { phone } });
    return found !== null && found.lastUsedAt >= this.validSince(now);
  }

  /** An online booking prolongs a valid phone; false when it is not verified. */
  async touch(
    phone: string,
    tx: Prisma.TransactionClient,
    now = new Date(),
  ): Promise<boolean> {
    const { count } = await tx.verifiedPhone.updateMany({
      where: { phone, lastUsedAt: { gte: this.validSince(now) } },
      data: { lastUsedAt: now },
    });
    return count > 0;
  }

  async markVerified(
    phone: string,
    tx: Prisma.TransactionClient,
    now = new Date(),
  ): Promise<void> {
    await tx.verifiedPhone.upsert({
      where: { phone },
      create: { phone, verifiedAt: now, lastUsedAt: now },
      update: { verifiedAt: now, lastUsedAt: now },
    });
  }

  async deleteExpired(now = new Date()): Promise<number> {
    const { count } = await this.db.verifiedPhone.deleteMany({
      where: { lastUsedAt: { lt: this.validSince(now) } },
    });
    return count;
  }

  private validSince(now: Date): Date {
    return subMonths(now, PHONE_VALID_MONTHS);
  }
}
