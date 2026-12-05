import { Injectable } from '@nestjs/common';
import { LoyaltyAccountType, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import {
  CERTIFICATE_NOTICE_INCLUDE,
  CertificateNoticeRow,
} from '../constants/certificate-notice.include.js';
import { LOYALTY_ACCOUNT_INCLUDE } from '../constants/loyalty-account.include.js';
import { LoyaltyAccountWithLocations } from '../interfaces/loyalty-account-with-locations.interface.js';
import { Sold } from '../interfaces/sold.interface.js';
import { SOLD_ACCOUNT_TYPES } from '../constants/loyalty.constants.js';
import { normalizeCertificateCode } from '../rules/certificate-code.rules.js';
import { soldAccount } from '../rules/loyalty-sale.rules.js';

type Tx = Prisma.TransactionClient;

/** Reads of LoyaltyAccount without locks. Writes go through the ledger (`LoyaltyLedgerFacade`). */
@Injectable()
export class LoyaltyAccountsService {
  constructor(private readonly db: DatabaseService) {}

  /** A certificate or an abonement by id; null for an unknown id or an account without a sale. */
  async findSoldById(
    accountId: string,
    tx: Tx = this.db,
  ): Promise<Sold<LoyaltyAccountWithLocations> | null> {
    const account = await tx.loyaltyAccount.findFirst({
      where: { id: accountId, type: { in: [...SOLD_ACCOUNT_TYPES] } },
      include: LOYALTY_ACCOUNT_INCLUDE,
    });
    return account && soldAccount(account);
  }

  /**
   * A certificate of the brand by an entered code (normalized). Null for a code of a wrong
   * format, an unknown one or a certificate of another brand: all are «not found».
   */
  async findByCode(
    brandId: string,
    input: string,
    tx: Tx = this.db,
  ): Promise<Sold<LoyaltyAccountWithLocations> | null> {
    const code = normalizeCertificateCode(input);
    if (!code) return null;
    const account = await tx.loyaltyAccount.findUnique({
      where: { code },
      include: LOYALTY_ACCOUNT_INCLUDE,
    });
    return account?.brandId === brandId ? soldAccount(account) : null;
  }

  /** The certificate with its client for a notice; null when there is none. */
  async findCertificateForNotice(
    accountId: string,
    tx: Tx = this.db,
  ): Promise<Sold<CertificateNoticeRow> | null> {
    const account = await tx.loyaltyAccount.findFirst({
      where: { id: accountId, type: LoyaltyAccountType.CERTIFICATE },
      include: CERTIFICATE_NOTICE_INCLUDE,
    });
    return account && soldAccount(account);
  }

  /** The certificate of a public page link. */
  async findByPublicToken(
    token: string,
  ): Promise<Sold<LoyaltyAccountWithLocations> | null> {
    const account = await this.db.loyaltyAccount.findUnique({
      where: { publicToken: token },
      include: LOYALTY_ACCOUNT_INCLUDE,
    });
    return account && soldAccount(account);
  }
}
