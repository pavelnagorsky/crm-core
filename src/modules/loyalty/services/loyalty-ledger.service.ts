import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { CERTIFICATE_UNIQUE_ATTEMPTS } from '../constants/loyalty.constants.js';
import { LOYALTY_ACCOUNT_INCLUDE } from '../constants/loyalty-account.include.js';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';
import { LoyaltyAccountType } from '../enums/loyalty-account-type.enum.js';
import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';
import { ChangeCertificateClientInput } from '../interfaces/change-certificate-client-input.interface.js';
import { ExtendCertificateInput } from '../interfaces/extend-certificate-input.interface.js';
import { IssueCertificateInput } from '../interfaces/issue-certificate-input.interface.js';
import { LedgerPlan } from '../interfaces/ledger-plan.interface.js';
import { LoyaltyAccountChange } from '../interfaces/loyalty-account-change.interface.js';
import { LoyaltyAccountWithLocations } from '../interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyEntryMeta } from '../interfaces/loyalty-entry-meta.interface.js';
import { RedeemCertificateInput } from '../interfaces/redeem-certificate-input.interface.js';
import { RedeemCertificateResult } from '../interfaces/redeem-certificate-result.interface.js';
import { RefundToCertificateInput } from '../interfaces/refund-to-certificate-input.interface.js';
import { ReverseRedeemInput } from '../interfaces/reverse-redeem-input.interface.js';
import { VoidCertificateInput } from '../interfaces/void-certificate-input.interface.js';
import { VoidSaleCertificatesInput } from '../interfaces/void-sale-certificates-input.interface.js';
import {
  generateCertificateCode,
  generatePublicToken,
} from '../rules/certificate-code.rules.js';
import {
  certificateEntryDate,
  certificateExpiryDate,
  certificateValidUntil,
  isPastValidityAt,
  notBeforeLatestEntry,
} from '../rules/certificate-validity.rules.js';
import {
  clientLinkEntry,
  planClientLink,
  planCredit,
  planExpire,
  planExtend,
  planIssue,
  planRedeem,
  planVoid,
} from '../rules/loyalty-ledger.rules.js';
import { EntryLine } from '../interfaces/ledger-entry-line.interface.js';

type Tx = Prisma.TransactionClient;

/** Kinds a sale void tolerates: the certificate was not touched. */
const UNTOUCHED_KINDS: LoyaltyEntryKind[] = [
  LoyaltyEntryKind.ISSUE,
  LoyaltyEntryKind.EXTEND,
];

/**
 * Owns LoyaltyAccount and LoyaltyEntry writes. Every method runs inside the caller's
 * transaction and locks the accounts it changes (SELECT ... FOR UPDATE); a caller changing
 * several accounts calls `lockAccounts` with all of them first, so locks go in id order.
 */
@Injectable()
export class LoyaltyLedgerService {
  constructor(private readonly brands: BrandService) {}

  /** Locks the accounts in id order and reads them; missing ids are absent from the map. */
  async lockAccounts(
    tx: Tx,
    accountIds: readonly string[],
  ): Promise<Map<string, LoyaltyAccountWithLocations>> {
    const ids = [...new Set(accountIds)].sort();
    if (!ids.length) return new Map();
    await tx.$queryRaw`
      SELECT "id" FROM "LoyaltyAccount"
      WHERE "id" IN (${Prisma.join(ids)})
      ORDER BY "id"
      FOR UPDATE
    `;
    const accounts = await tx.loyaltyAccount.findMany({
      where: { id: { in: ids } },
      include: LOYALTY_ACCOUNT_INCLUDE,
    });
    return new Map(accounts.map((account) => [account.id, account]));
  }

  /** A new ACTIVE certificate of a confirmed sale line, with its ISSUE line. */
  async issueCertificate(
    tx: Tx,
    input: IssueCertificateInput,
  ): Promise<LoyaltyAccountWithLocations> {
    const { terms } = input;
    const plan = planIssue(terms.amount);
    const serialNumber = await this.brands.nextCertificateNumber(
      tx,
      input.brandId,
    );
    const code = await this.unique(tx, generateCertificateCode, (value) => ({
      code: value,
    }));
    const publicToken = await this.unique(tx, generatePublicToken, (value) => ({
      publicToken: value,
    }));
    const validUntil = certificateValidUntil(
      input.issuedAt,
      input.timezone,
      terms.validityValue,
      terms.validityUnit,
    );
    const account = await tx.loyaltyAccount.create({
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
    await this.writeEntries(tx, account, plan.entries, {
      occurredAt: input.issuedAt,
      actor: input.actor,
      locationId: input.soldLocationId,
      orderId: input.orderId,
    });
    return account;
  }

  /**
   * REDEEM of a CERTIFICATE payment record. Defends the invariants (ACTIVE, amount within the
   * balance); validity by the payment day, location and scope are checked by the caller first.
   * Links a certificate without a client to the order client.
   */
  async redeem(
    tx: Tx,
    input: RedeemCertificateInput,
  ): Promise<RedeemCertificateResult> {
    const account = await this.lockOne(tx, input.accountId);
    const redeemed = planRedeem(account, input.amount);
    const lines: EntryLine[] = redeemed.entries.map((entry) => ({
      ...entry,
      clientId: input.clientId,
    }));
    let state: LedgerPlan = redeemed;
    const link = account.clientId === null && input.clientId !== null;
    if (link) {
      state = planClientLink(redeemed);
      lines.push(
        ...state.entries.map((entry) => ({ ...entry, clientId: input.clientId })),
      );
    }
    await this.writeEntries(tx, account, lines, {
      occurredAt: input.occurredAt,
      actor: input.actor,
      locationId: input.locationId,
      orderId: input.orderId,
      bookingId: input.bookingId,
      paymentId: input.paymentId,
    });
    const updated = await this.saveState(tx, account.id, state, {
      ...(link
        ? {
            clientId: input.clientId,
            clientLinkedAt: certificateEntryDate(account, input.occurredAt),
          }
        : {}),
    });
    return { account: updated, linkedClient: link };
  }

  /**
   * REDEEM_REVERSAL of a voided CERTIFICATE payment record. On EXPIRED or VOIDED, or when it
   * falls after the last valid day, the amount is written off right after (see `planCredit`).
   * Removes the client link the payment, or a payment it replaced, made (see `keepClientLink`).
   */
  async reverseRedeem(
    tx: Tx,
    input: ReverseRedeemInput,
  ): Promise<LoyaltyAccountWithLocations> {
    const account = await this.lockOne(tx, input.accountId);
    const credited = planCredit(
      account,
      LoyaltyEntryKind.REDEEM_REVERSAL,
      input.amount,
      this.creditPastValidity(account, input.occurredAt),
    );
    const lines: EntryLine[] = [...credited.entries];
    const unlink =
      !input.keepClientLink &&
      (await this.linkMadeOnlyBy(tx, account, [
        input.paymentId,
        ...input.replacedPaymentIds,
      ]));
    if (unlink)
      lines.push({ ...clientLinkEntry(credited.balance), clientId: null });
    await this.writeEntries(tx, account, lines, {
      occurredAt: input.occurredAt,
      actor: input.actor,
      locationId: input.locationId,
      orderId: input.orderId,
      bookingId: input.bookingId,
      paymentId: input.paymentId,
      reason: input.reason,
    });
    return this.saveState(
      tx,
      account.id,
      credited,
      unlink ? { clientId: null, clientLinkedAt: null } : {},
    );
  }

  /**
   * REFUND of order money back to the certificate; written off at once on EXPIRED or VOIDED,
   * or when it falls after the last valid day.
   */
  async refund(
    tx: Tx,
    input: RefundToCertificateInput,
  ): Promise<LoyaltyAccountWithLocations> {
    const account = await this.lockOne(tx, input.accountId);
    const plan = planCredit(
      account,
      LoyaltyEntryKind.REFUND,
      input.amount,
      this.creditPastValidity(account, input.occurredAt),
    );
    await this.writeEntries(tx, account, plan.entries, {
      occurredAt: input.occurredAt,
      actor: input.actor,
      locationId: input.locationId,
      orderId: input.orderId,
      bookingId: input.bookingId,
      paymentId: input.paymentId,
      reason: input.reason,
    });
    return this.saveState(tx, account.id, plan, {});
  }

  /**
   * Voids every certificate of a sale being voided. Each must be untouched: ACTIVE, full
   * balance, no lines but ISSUE and EXTEND; otherwise 409 CERTIFICATE_ALREADY_USED with
   * `{ accountIds }` and nothing changes. Returns the voided accounts (none for a sale without
   * certificates).
   */
  async voidForSale(
    tx: Tx,
    input: VoidSaleCertificatesInput,
  ): Promise<LoyaltyAccountWithLocations[]> {
    const ids = (
      await tx.loyaltyAccount.findMany({
        where: { orderId: input.orderId },
        select: { id: true },
      })
    ).map((row) => row.id);
    if (!ids.length) return [];
    const accounts = await this.lockAccounts(tx, ids);
    const touched = new Set(
      (
        await tx.loyaltyEntry.findMany({
          where: { accountId: { in: ids }, kind: { notIn: UNTOUCHED_KINDS } },
          select: { accountId: true },
          distinct: ['accountId'],
        })
      ).map((row) => row.accountId),
    );
    for (const account of accounts.values())
      if (
        account.status !== LoyaltyAccountStatus.ACTIVE ||
        !account.balance.eq(account.initialAmount)
      )
        touched.add(account.id);
    if (touched.size)
      throw new AppException(
        ErrorCode.CERTIFICATE_ALREADY_USED,
        HttpStatus.CONFLICT,
        { accountIds: [...touched].sort() },
      );
    const voided: LoyaltyAccountWithLocations[] = [];
    for (const account of accounts.values()) {
      const plan = planVoid(account);
      if (!plan) continue;
      await this.writeEntries(tx, account, plan.entries, {
        occurredAt: input.occurredAt,
        actor: input.actor,
        locationId: account.soldLocationId,
        orderId: input.orderId,
        reason: input.reason,
      });
      voided.push(
        await this.saveState(tx, account.id, plan, {
          voidedAt: new Date(),
          voidReason: input.reason,
        }),
      );
    }
    return voided;
  }

  /**
   * Manual void: VOID of the whole balance with the refund amount, if any. The line is dated
   * `input.occurredAt` (the refund date), not before the latest line of the journal. An
   * already VOIDED account stays as is.
   */
  async voidAccount(
    tx: Tx,
    input: VoidCertificateInput,
  ): Promise<LoyaltyAccountChange> {
    const account = await this.lockOne(tx, input.accountId);
    const plan = planVoid(account);
    if (!plan) return { account, changed: false };
    const latest = await tx.loyaltyEntry.aggregate({
      where: { accountId: account.id },
      _max: { occurredAt: true },
    });
    const lines = plan.entries.map((entry) => ({
      ...entry,
      refundAmount: input.refundAmount,
    }));
    await this.writeEntries(tx, account, lines, {
      occurredAt: notBeforeLatestEntry(
        input.occurredAt,
        latest._max.occurredAt,
      ),
      actor: input.actor,
      locationId: input.locationId,
      reason: input.reason,
    });
    return {
      account: await this.saveState(tx, account.id, plan, {
        voidedAt: new Date(),
        voidReason: input.reason,
      }),
      changed: true,
    };
  }

  /**
   * Expiry of an ACTIVE account: EXPIRE of the balance (EXPIRED), or USED without a line when
   * the balance is 0. Nothing changes for other statuses. The line is dated `meta.occurredAt`
   * or the latest line of the journal, whichever is later (`certificateExpiryDate`).
   */
  async expire(
    tx: Tx,
    accountId: string,
    meta: LoyaltyEntryMeta,
  ): Promise<LoyaltyAccountChange> {
    const account = await this.lockOne(tx, accountId);
    const plan = planExpire(account);
    if (!plan) return { account, changed: false };
    const latest = await tx.loyaltyEntry.aggregate({
      where: { accountId },
      _max: { occurredAt: true },
    });
    await this.writeEntries(tx, account, plan.entries, {
      ...meta,
      occurredAt: certificateExpiryDate(
        meta.occurredAt,
        latest._max.occurredAt,
      ),
    });
    return {
      account: await this.saveState(tx, account.id, plan, {}),
      changed: true,
    };
  }

  /**
   * Moves the last valid day later. An EXPIRED account gets back what burnt since its last
   * extension (its EXPIRE lines after the last EXTEND) and becomes ACTIVE. Not on VOIDED;
   * the new day must be later than the current one (400 CERTIFICATE_EXTEND_NOT_LATER).
   */
  async extend(
    tx: Tx,
    input: ExtendCertificateInput,
  ): Promise<LoyaltyAccountWithLocations> {
    const account = await this.lockOne(tx, input.accountId);
    const validUntil = TimeUtils.dateOnly(input.validUntil);
    if (validUntil <= account.validUntil)
      throw new AppException(
        ErrorCode.CERTIFICATE_EXTEND_NOT_LATER,
        HttpStatus.BAD_REQUEST,
      );
    const burnt =
      account.status === LoyaltyAccountStatus.EXPIRED
        ? await this.burntSinceLastExtend(tx, account.id)
        : new Prisma.Decimal(0);
    const plan = planExtend(account, burnt);
    const lines: EntryLine[] = plan.entries.map((entry) => ({
      ...entry,
      validUntilFrom: account.validUntil,
      validUntilTo: validUntil,
    }));
    await this.writeEntries(tx, account, lines, {
      occurredAt: input.occurredAt,
      actor: input.actor,
      reason: input.reason,
    });
    return this.saveState(tx, account.id, plan, { validUntil });
  }

  /**
   * Manual client link or unlink (CLIENT_LINKED with the reason). Not on VOIDED (409
   * CERTIFICATE_VOIDED); the same client again changes nothing.
   */
  async changeClient(
    tx: Tx,
    input: ChangeCertificateClientInput,
  ): Promise<LoyaltyAccountChange> {
    const account = await this.lockOne(tx, input.accountId);
    const plan = planClientLink(account);
    if (account.clientId === input.clientId) return { account, changed: false };
    await this.writeEntries(
      tx,
      account,
      plan.entries.map((entry) => ({ ...entry, clientId: input.clientId })),
      {
        occurredAt: input.occurredAt,
        actor: input.actor,
        reason: input.reason,
      },
    );
    return {
      account: await this.saveState(tx, account.id, plan, {
        clientId: input.clientId,
        clientLinkedAt: input.clientId ? new Date() : null,
      }),
      changed: true,
    };
  }

  /** A credit at `occurredAt` falls after the last valid day in the account zone. */
  private creditPastValidity(
    account: LoyaltyAccountWithLocations,
    occurredAt: Date,
  ): boolean {
    return isPastValidityAt(account, certificateEntryDate(account, occurredAt));
  }

  private async lockOne(
    tx: Tx,
    accountId: string,
  ): Promise<LoyaltyAccountWithLocations> {
    const account = (await this.lockAccounts(tx, [accountId])).get(accountId);
    if (!account)
      throw new AppException(
        ErrorCode.CERTIFICATE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
        { accountId },
      );
    return account;
  }

  /**
   * The current client link was made by this payment and still holds only through it: the
   * latest CLIENT_LINKED line names the client and one of `paymentIds` (the voided record or
   * a record it replaced: a replacement keeping the certificate moves no link line), and no
   * other REDEEM of the client with this account is still active (not followed by its
   * REDEEM_REVERSAL). A manual link after it names no payment and keeps the link.
   */
  private async linkMadeOnlyBy(
    tx: Tx,
    account: LoyaltyAccountWithLocations,
    paymentIds: readonly string[],
  ): Promise<boolean> {
    if (!account.clientId) return false;
    const lastLink = await tx.loyaltyEntry.findFirst({
      where: { accountId: account.id, kind: LoyaltyEntryKind.CLIENT_LINKED },
      orderBy: { createdAt: 'desc' },
      select: { paymentId: true, clientId: true },
    });
    if (
      !lastLink?.paymentId ||
      !paymentIds.includes(lastLink.paymentId) ||
      lastLink.clientId !== account.clientId
    )
      return false;
    const [redeems, reversals] = await Promise.all([
      tx.loyaltyEntry.findMany({
        where: {
          accountId: account.id,
          kind: LoyaltyEntryKind.REDEEM,
          clientId: account.clientId,
          paymentId: { notIn: [...paymentIds] },
        },
        select: { paymentId: true },
      }),
      tx.loyaltyEntry.findMany({
        where: {
          accountId: account.id,
          kind: LoyaltyEntryKind.REDEEM_REVERSAL,
        },
        select: { paymentId: true },
      }),
    ]);
    const reversed = new Set(reversals.map((row) => row.paymentId));
    return redeems.every((row) => reversed.has(row.paymentId));
  }

  /** What EXPIRE lines wrote off since the last EXTEND, positive. */
  private async burntSinceLastExtend(
    tx: Tx,
    accountId: string,
  ): Promise<Prisma.Decimal> {
    const lastExtend = await tx.loyaltyEntry.findFirst({
      where: { accountId, kind: LoyaltyEntryKind.EXTEND },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    const burnt = await tx.loyaltyEntry.aggregate({
      where: {
        accountId,
        kind: LoyaltyEntryKind.EXPIRE,
        ...(lastExtend ? { createdAt: { gt: lastExtend.createdAt } } : {}),
      },
      _sum: { amount: true },
    });
    return (burnt._sum.amount ?? new Prisma.Decimal(0)).neg();
  }

  /**
   * Appends lines in order. createdAt is set here, strictly after the last line of the
   * account, so the journal order is exact even within one transaction (now() is the
   * transaction start in Postgres). occurredAt is never before the ISSUE of the account
   * (`certificateEntryDate`): no line lands in a period before the certificate existed.
   */
  private async writeEntries(
    tx: Tx,
    account: { id: string; issuedAt: Date },
    lines: readonly EntryLine[],
    meta: LoyaltyEntryMeta,
  ): Promise<void> {
    if (!lines.length) return;
    const accountId = account.id;
    const occurredAt = certificateEntryDate(account, meta.occurredAt);
    const last = await tx.loyaltyEntry.findFirst({
      where: { accountId },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    const start = Math.max(Date.now(), (last?.createdAt.getTime() ?? 0) + 1);
    await tx.loyaltyEntry.createMany({
      data: lines.map((entry, index) => ({
        accountId,
        kind: entry.kind,
        amount: entry.amount,
        balanceAfter: entry.balanceAfter,
        locationId: meta.locationId ?? null,
        orderId: meta.orderId ?? null,
        bookingId: meta.bookingId ?? null,
        paymentId:
          entry.paymentId !== undefined ? entry.paymentId : (meta.paymentId ?? null),
        clientId: entry.clientId ?? null,
        validUntilFrom: entry.validUntilFrom ?? null,
        validUntilTo: entry.validUntilTo ?? null,
        refundAmount: entry.refundAmount ?? null,
        reason: meta.reason ?? null,
        occurredAt,
        createdById: meta.actor.id ?? null,
        createdByName: meta.actor.name,
        createdAt: new Date(start + index),
      })),
    });
  }

  private saveState(
    tx: Tx,
    accountId: string,
    state: LedgerPlan,
    data: Prisma.LoyaltyAccountUncheckedUpdateInput,
  ): Promise<LoyaltyAccountWithLocations> {
    return tx.loyaltyAccount.update({
      where: { id: accountId },
      data: { ...data, balance: state.balance, status: state.status },
      include: LOYALTY_ACCOUNT_INCLUDE,
    });
  }

  /** A random value not taken yet; the unique index stays the final guard. */
  private async unique(
    tx: Tx,
    generate: () => string,
    where: (value: string) => Prisma.LoyaltyAccountWhereUniqueInput,
  ): Promise<string> {
    for (let attempt = 0; attempt < CERTIFICATE_UNIQUE_ATTEMPTS; attempt++) {
      const value = generate();
      const taken = await tx.loyaltyAccount.findUnique({
        where: where(value),
        select: { id: true },
      });
      if (!taken) return value;
    }
    throw new Error('No free certificate code or token');
  }
}
