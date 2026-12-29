import { certificateValidUntilOf } from '../rules/certificate-columns.rules.js';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { DatabaseService } from '../../../database/database.service.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { LoyaltyAccountType, LoyaltyEntryKind, Prisma } from '@prisma/client';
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
      accounts.flatMap((account) =>
        account.orderItemId === null
          ? []
          : [
              [
                account.orderItemId,
                {
                  id: account.id,
                  code: account.code ? formatCertificateCode(account.code) : '',
                  serialNumber: account.serialNumber ?? 0,
                  publicUrl: account.publicToken
                    ? certificatePublicUrl(
                        this.frontendDomain,
                        account.publicToken,
                      )
                    : '',
                  validUntil: TimeUtils.dateOnlyStr(
                    certificateValidUntilOf(account),
                  ),
                },
              ] as const,
            ],
      ),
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
      select: {
        id: true,
        orderItemId: true,
        serialNumber: true,
        name: true,
        status: true,
      },
    });
    return new Map(
      accounts.flatMap((account) =>
        account.orderItemId === null || account.name === null
          ? []
          : [
              [
                account.orderItemId,
                {
                  id: account.id,
                  serialNumber: account.serialNumber ?? 0,
                  name: account.name,
                  status: account.status,
                },
              ] as const,
            ],
      ),
    );
  }

  /**
   * Money given back to the buyer per sold certificate or abonement line (sum of `refundAmount` on VOID),
   * by order item id; lines without a refund are absent. Payroll lowers the seller commission by it.
   */
  async refundedByOrderItems(
    orderItemIds: readonly string[],
  ): Promise<Map<string, Prisma.Decimal>> {
    const ids = [...new Set(orderItemIds)];
    if (!ids.length) return new Map();
    const entries = await this.db.loyaltyEntry.findMany({
      where: {
        kind: LoyaltyEntryKind.VOID,
        refundAmount: { not: null },
        account: { orderItemId: { in: ids } },
      },
      select: {
        refundAmount: true,
        account: { select: { orderItemId: true } },
      },
    });
    const refunded = new Map<string, Prisma.Decimal>();
    for (const entry of entries) {
      const itemId = entry.account.orderItemId;
      if (!itemId || !entry.refundAmount) continue;
      refunded.set(
        itemId,
        (refunded.get(itemId) ?? new Prisma.Decimal(0)).add(entry.refundAmount),
      );
    }
    return refunded;
  }
}
