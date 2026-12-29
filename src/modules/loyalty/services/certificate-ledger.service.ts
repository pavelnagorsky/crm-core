import { Injectable } from '@nestjs/common';
import { BrandCounterKind, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { actionNow } from '../../../shared/time/action-clock.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BrandCounterService } from '../../brand/counters/brand-counter.service.js';
import { CERTIFICATE_UNIQUE_ATTEMPTS } from '../constants/loyalty.constants.js';
import { LOYALTY_ACCOUNT_INCLUDE } from '../constants/loyalty-account.include.js';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';
import { LoyaltyAccountType } from '../enums/loyalty-account-type.enum.js';
import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';
import { AccountLedgerPart } from '../interfaces/account-ledger-part.interface.js';
import { IssueCertificateInput } from '../interfaces/issue-certificate-input.interface.js';
import { LoyaltyAccountChange } from '../interfaces/loyalty-account-change.interface.js';
import { LoyaltyAccountWithLocations } from '../interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyEntryMeta } from '../interfaces/loyalty-entry-meta.interface.js';
import {
  generateCertificateCode,
  generatePublicToken,
} from '../rules/certificate-code.rules.js';
import { certificateValidUntil } from '../rules/certificate-validity.rules.js';
import {
  planClientLink,
  planExpire,
  planExtend,
  planIssue,
  planVoid,
} from '../rules/loyalty-ledger.rules.js';
import { LoyaltyJournalService } from './loyalty-journal.service.js';

/**
 * Journal lines of a gift certificate: one balance of money (docs/loyalty-stage1-api.md). The sale,
 * and its part of the operations every type has (`AccountLedgerPart`).
 */
@Injectable()
export class CertificateLedgerService implements AccountLedgerPart {
  constructor(
    private readonly counters: BrandCounterService,
    private readonly journal: LoyaltyJournalService,
    private readonly db: DatabaseService,
  ) {}

  /** A new ACTIVE certificate of a confirmed sale line, with its ISSUE line. */
  async issue(
    input: IssueCertificateInput,
  ): Promise<LoyaltyAccountWithLocations> {
    requireTransaction();
    const { terms } = input;
    const plan = planIssue(terms.amount);
    const serialNumber = await this.counters.next(
      input.brandId,
      BrandCounterKind.CERTIFICATE,
    );
    const code = await this.unique(generateCertificateCode, (value) => ({
      code: value,
    }));
    const publicToken = await this.unique(generatePublicToken, (value) => ({
      publicToken: value,
    }));
    const validUntil = certificateValidUntil(
      input.issuedAt,
      input.timezone,
      terms.validityValue,
      terms.validityUnit,
    );
    const account = await this.db.loyaltyAccount.create({
      data: {
        brandId: input.brandId,
        type: LoyaltyAccountType.CERTIFICATE,
        status: plan.status,
        templateId: terms.templateId,
        code,
        serialNumber,
        publicToken,
        name: terms.name,
        initialAmount: terms.amount,
        balance: plan.balance,
        currency: input.currency,
        validUntil: TimeUtils.dateOnly(validUntil),
        timezone: input.timezone,
        forServices: terms.forServices,
        forProducts: terms.forProducts,
        allLocations: terms.allLocations,
        terms: terms.terms,
        soldLocationId: input.soldLocationId,
        orderId: input.orderId,
        orderItemId: input.orderItemId,
        sellerStaffId: input.sellerStaffId,
        issuedAt: input.issuedAt,
        createdAt: actionNow(),
        locations: terms.allLocations
          ? undefined
          : {
              createMany: {
                data: [...new Set(terms.locationIds)].map((locationId) => ({
                  locationId,
                })),
              },
            },
      },
      include: LOYALTY_ACCOUNT_INCLUDE,
    });
    await this.journal.writeEntries(account, plan.entries, {
      occurredAt: input.issuedAt,
      actor: input.actor,
      locationId: input.soldLocationId,
      orderId: input.orderId,
    });
    return account;
  }

  /** EXPIRE of the balance (EXPIRED), or USED without a line at balance 0. */
  async expire(
    account: LoyaltyAccountWithLocations,
    meta: LoyaltyEntryMeta,
  ): Promise<LoyaltyAccountChange> {
    const plan = planExpire(account);
    if (!plan) return { account, changed: false };
    await this.journal.writeEntries(account, plan.entries, meta);
    return {
      account: await this.journal.saveState(account.id, plan, {}),
      changed: true,
    };
  }

  /** EXTEND; an EXPIRED certificate gets back what burnt since its last extension. */
  async extend(
    account: LoyaltyAccountWithLocations,
    validUntil: Date,
    meta: LoyaltyEntryMeta,
  ): Promise<LoyaltyAccountWithLocations> {
    const burnt =
      account.status === LoyaltyAccountStatus.EXPIRED
        ? await this.burntSinceLastExtend(account.id)
        : new Prisma.Decimal(0);
    const plan = planExtend(account, burnt);
    await this.journal.writeEntries(
      account,
      plan.entries.map((entry) => ({
        ...entry,
        validUntilFrom: account.validUntil,
        validUntilTo: validUntil,
      })),
      meta,
    );
    return this.journal.saveState(account.id, plan, { validUntil });
  }

  /** VOID of the whole balance, the refund on the line; null when already VOIDED. */
  async void(
    account: LoyaltyAccountWithLocations,
    meta: LoyaltyEntryMeta,
    refundAmount: Prisma.Decimal | null,
  ): Promise<LoyaltyAccountWithLocations | null> {
    const plan = planVoid(account);
    if (!plan) return null;
    await this.journal.writeEntries(
      account,
      plan.entries.map((entry, index) => ({
        ...entry,
        refundAmount: index === plan.entries.length - 1 ? refundAmount : null,
      })),
      meta,
    );
    return this.journal.saveState(account.id, plan, {
      voidedAt: new Date(),
      voidReason: meta.reason ?? null,
    });
  }

  /** Link to a client or unlink (null); not on VOIDED (409 CERTIFICATE_VOIDED). */
  async changeClient(
    account: LoyaltyAccountWithLocations,
    clientId: string | null,
    meta: LoyaltyEntryMeta,
  ): Promise<LoyaltyAccountChange> {
    const plan = planClientLink(account);
    if (account.clientId === clientId) return { account, changed: false };
    await this.journal.writeEntries(
      account,
      plan.entries.map((entry) => ({ ...entry, clientId })),
      meta,
    );
    return {
      account: await this.journal.saveState(account.id, plan, {
        clientId,
        clientLinkedAt: clientId ? new Date() : null,
      }),
      changed: true,
    };
  }

  /** What EXPIRE lines wrote off since the last EXTEND, positive. */
  private async burntSinceLastExtend(
    accountId: string,
  ): Promise<Prisma.Decimal> {
    const since = await this.journal.lastExtendAt(accountId);
    const burnt = await this.db.loyaltyEntry.aggregate({
      where: {
        accountId,
        kind: LoyaltyEntryKind.EXPIRE,
        ...(since ? { createdAt: { gt: since } } : {}),
      },
      _sum: { amount: true },
    });
    return (burnt._sum.amount ?? new Prisma.Decimal(0)).neg();
  }

  /** A random value not taken yet; the unique index stays the final guard. */
  private async unique(
    generate: () => string,
    where: (value: string) => Prisma.LoyaltyAccountWhereUniqueInput,
  ): Promise<string> {
    for (let attempt = 0; attempt < CERTIFICATE_UNIQUE_ATTEMPTS; attempt++) {
      const value = generate();
      const taken = await this.db.loyaltyAccount.findUnique({
        where: where(value),
        select: { id: true },
      });
      if (!taken) return value;
    }
    throw new Error('No free certificate code or token');
  }
}
