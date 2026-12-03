import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { LOYALTY_ACCOUNT_INCLUDE } from '../constants/loyalty-account.include.js';
import { LoyaltyAccountWithLocations } from '../interfaces/loyalty-account-with-locations.interface.js';
import { normalizeCertificateCode } from '../rules/certificate-code.rules.js';

type Tx = Prisma.TransactionClient;

/** Reads of LoyaltyAccount without locks. Writes go through LoyaltyLedgerService. */
@Injectable()
export class LoyaltyAccountsService {
  constructor(private readonly db: DatabaseService) {}

  findById(
    accountId: string,
    tx: Tx = this.db,
  ): Promise<LoyaltyAccountWithLocations | null> {
    return tx.loyaltyAccount.findUnique({
      where: { id: accountId },
      include: LOYALTY_ACCOUNT_INCLUDE,
    });
  }

  /**
   * A certificate of the brand by an entered code (normalized). Null for a code of a wrong
   * format, an unknown one or a certificate of another brand: all are «not found».
   */
  async findByCode(
    brandId: string,
    input: string,
    tx: Tx = this.db,
  ): Promise<LoyaltyAccountWithLocations | null> {
    const code = normalizeCertificateCode(input);
    if (!code) return null;
    const account = await tx.loyaltyAccount.findUnique({
      where: { code },
      include: LOYALTY_ACCOUNT_INCLUDE,
    });
    return account?.brandId === brandId ? account : null;
  }

  findByPublicToken(
    token: string,
  ): Promise<LoyaltyAccountWithLocations | null> {
    return this.db.loyaltyAccount.findUnique({
      where: { publicToken: token },
      include: LOYALTY_ACCOUNT_INCLUDE,
    });
  }
}
