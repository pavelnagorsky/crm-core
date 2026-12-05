import { certificateValidUntilOf } from '../rules/certificate-columns.rules.js';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { DatabaseService } from '../../../database/database.service.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { LoyaltyAccountType } from '@prisma/client';
import { SoldAbonement } from '../interfaces/sold-abonement.interface.js';
import { SoldCertificate } from '../interfaces/sold-certificate.interface.js';
import {
  certificatePublicUrl,
  formatCertificateCode,
} from '../rules/certificate-code.rules.js';

/** Reads of certificates for the sale and payment views of orders. No locks. */
@Injectable()
export class CertificateOrderReadsService {
  private readonly frontendDomain: string;

  constructor(
    private readonly db: DatabaseService,
    config: ConfigService,
  ) {
    this.frontendDomain = config.get<IFrontendConfig>('frontend')!.domain;
  }

  /** Displayed codes of certificate accounts by id; unknown ids are absent. */
  async codes(accountIds: readonly string[]): Promise<Map<string, string>> {
    const ids = [...new Set(accountIds)];
    if (!ids.length) return new Map();
    const accounts = await this.db.loyaltyAccount.findMany({
      where: { id: { in: ids } },
      select: { id: true, code: true },
    });
    return new Map(
      accounts.flatMap((account) =>
        account.code
          ? [[account.id, formatCertificateCode(account.code)] as const]
          : [],
      ),
    );
  }

  /** The certificates sold by order lines, by order item id; lines without one are absent. */
  async soldByOrderItems(
    orderItemIds: readonly string[],
  ): Promise<Map<string, SoldCertificate>> {
    const ids = [...new Set(orderItemIds)];
    if (!ids.length) return new Map();
    const accounts = await this.db.loyaltyAccount.findMany({
      where: { orderItemId: { in: ids } },
      select: {
        id: true,
        orderItemId: true,
        code: true,
        serialNumber: true,
        publicToken: true,
        validUntil: true,
      },
    });
    return new Map(
      accounts.map((account) => [
        account.orderItemId,
        {
          id: account.id,
          code: account.code ? formatCertificateCode(account.code) : '',
          serialNumber: account.serialNumber ?? 0,
          publicUrl: account.publicToken
            ? certificatePublicUrl(this.frontendDomain, account.publicToken)
            : '',
          validUntil: TimeUtils.dateOnlyStr(certificateValidUntilOf(account)),
        },
      ]),
    );
  }

  /** The abonements sold by order lines, by order item id; lines without one are absent. */
  async abonementsByOrderItems(
    orderItemIds: readonly string[],
  ): Promise<Map<string, SoldAbonement>> {
    const ids = [...new Set(orderItemIds)];
    if (!ids.length) return new Map();
    const accounts = await this.db.loyaltyAccount.findMany({
      where: { orderItemId: { in: ids }, type: LoyaltyAccountType.ABONEMENT },
      select: { id: true, orderItemId: true, serialNumber: true, name: true, status: true },
    });
    return new Map(
      accounts.map((account) => [
        account.orderItemId,
        {
          id: account.id,
          serialNumber: account.serialNumber ?? 0,
          name: account.name,
          status: account.status,
        },
      ]),
    );
  }
}
