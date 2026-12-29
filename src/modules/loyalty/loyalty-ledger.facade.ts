import { HttpStatus, Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import { AppException } from '../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../shared/time/time.utils.js';
import { ErrorCode } from '../../shared/validation/error-codes.enum.js';
import { AuditEntity } from '../audit/enums/audit-entity.enum.js';
import { DomainEventPublisher } from '../domain-events/services/domain-event-publisher.service.js';
import { LoyaltyAccountStatus } from './enums/loyalty-account-status.enum.js';
import { LoyaltyAccountType } from './enums/loyalty-account-type.enum.js';
import { LoyaltyEntryKind } from './enums/loyalty-entry-kind.enum.js';
import { AccountLedgerPart } from './interfaces/account-ledger-part.interface.js';
import { BonusPaymentTerms } from './interfaces/bonus-payment-terms.interface.js';
import { ChangeAccountClientInput } from './interfaces/change-account-client-input.interface.js';
import { ExtendAccountInput } from './interfaces/extend-account-input.interface.js';
import { EntryLine } from './interfaces/ledger-entry-line.interface.js';
import { LedgerPlan } from './interfaces/ledger-plan.interface.js';
import { LoyaltyAccountChange } from './interfaces/loyalty-account-change.interface.js';
import { LoyaltyAccountWithLocations } from './interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyEntryMeta } from './interfaces/loyalty-entry-meta.interface.js';
import { RedeemCheck } from './interfaces/redeem-check.interface.js';
import { SoldAccountType } from './interfaces/sold-account-type.interface.js';
import { RedeemInput } from './interfaces/redeem-input.interface.js';
import { RedeemResult } from './interfaces/redeem-result.interface.js';
import { RefundToAccountInput } from './interfaces/refund-to-account-input.interface.js';
import { ReverseRedeemInput } from './interfaces/reverse-redeem-input.interface.js';
import { VoidLoyaltyAccountInput } from './interfaces/void-loyalty-account-input.interface.js';
import { VoidSaleAccountsInput } from './interfaces/void-sale-accounts-input.interface.js';
import { ACCOUNT_TYPE_POLICIES } from './policies/account-type-policies.js';
import {
  certificateEntryDate,
  certificateExpiryDate,
  isPastValidityAt,
  notBeforeLatestEntry,
} from './rules/certificate-validity.rules.js';
import {
  clientLinkEntry,
  planClientLink,
  planCredit,
  planRedeem,
} from './rules/loyalty-ledger.rules.js';
import { AbonementLedgerService } from './services/abonement-ledger.service.js';
import { BonusTermsService } from './services/bonus-terms.service.js';
import { CertificateLedgerService } from './services/certificate-ledger.service.js';
import { LoyaltyJournalService } from './services/loyalty-journal.service.js';

/**
 * Journal writes every account type has (docs/loyalty-stage1-api.md, docs/loyalty-stage3-api.md):
 * money in and out by payments, a sale void, expiry, extension, client change, void with refund.
 * Each takes the account type and follows its policy (`AccountTypePolicy`): its errors, what it
 * tolerates, whether it pays; the lines come from the type part (`AccountLedgerPart`). Every
 * method runs inside the caller's transaction and locks the accounts it changes; a caller changing
 * several accounts calls `lockAccounts` with all of them first, so locks go in id order.
 */
@Injectable()
export class LoyaltyLedgerFacade {
  private readonly parts: Readonly<Record<SoldAccountType, AccountLedgerPart>>;

  constructor(
    private readonly journal: LoyaltyJournalService,
    private readonly publisher: DomainEventPublisher,
    certificates: CertificateLedgerService,
    abonements: AbonementLedgerService,
    private readonly bonusTerms: BonusTermsService,
    private readonly db: DatabaseService,
  ) {
    this.parts = {
      [LoyaltyAccountType.CERTIFICATE]: certificates,
      [LoyaltyAccountType.ABONEMENT]: abonements,
    };
  }

  /**
   * The lines of a sold account (certificate, abonement). A bonus account is never sold, voided,
   * extended or handed over: its lines come from the bonus operations (docs/loyalty-stage2-api.md).
   */
  private part(type: LoyaltyAccountType): AccountLedgerPart {
    if (type === LoyaltyAccountType.BONUS)
      throw new Error('A bonus account has no sale lines');
    return this.parts[type];
  }

  /** Locks accounts with SELECT ... FOR UPDATE in id order; missing ids are absent. */
  lockAccounts(
    accountIds: readonly string[],
  ): Promise<Map<string, LoyaltyAccountWithLocations>> {
    return this.journal.lockAccounts(accountIds);
  }

  // ─── Payments ──────────────────────────────────────────────────────────────

  /** The bonus account of a client that a bonus payment takes, not locked; null when there is none yet. */
  async bonusAccountId(
    brandId: string,
    clientId: string,
  ): Promise<string | null> {
    return (await this.bonusTerms.account(brandId, clientId))?.id ?? null;
  }

  /** Paying with bonuses in the brand (docs/loyalty-stage2-api.md, section 6); null - never set up. */
  bonusPaymentTerms(brandId: string): Promise<BonusPaymentTerms | null> {
    return this.bonusTerms.terms(brandId);
  }

  /**
   * Checks of one account in a payment, in the contract order of its type (a certificate:
   * NOT_FOUND 404, VOIDED, EXPIRED, WRONG_LOCATION, BALANCE_EXCEEDED 409). A type that never pays
   * is not found. The scope check needs the order and is the caller's.
   */
  assertCanRedeem(
    type: LoyaltyAccountType,
    account: LoyaltyAccountWithLocations | null,
    check: RedeemCheck,
  ): asserts account is LoyaltyAccountWithLocations {
    const policy = ACCOUNT_TYPE_POLICIES[type];
    const problem = policy.redeemIneligibility
      ? policy.redeemIneligibility(account, check)
      : {
          error: policy.notFound,
          status: HttpStatus.NOT_FOUND,
          responseValue: account ? { accountId: account.id } : {},
        };
    if (problem)
      throw new AppException(
        problem.error,
        problem.status,
        problem.responseValue,
      );
  }

  /**
   * REDEEM of a payment record with the account: the checks of `assertCanRedeem` under the lock,
   * then the line. An account without a client gets linked to the order client. Publishes the
   * type event (`policy.redeemed`) unless the payment only replaces one that took the same amount.
   */
  async redeem(
    type: LoyaltyAccountType,
    input: RedeemInput,
  ): Promise<RedeemResult> {
    const policy = ACCOUNT_TYPE_POLICIES[type];
    const account = await this.journal.lock(policy, input.accountId);
    this.assertCanRedeem(type, account, {
      brandId: input.brandId,
      locationId: input.locationId,
      occurredAt: input.occurredAt,
      amount: input.amount,
      bonus: input.bonus,
    });
    const planned = planRedeem(account, input.amount);
    const redeemed = policy.alwaysActive
      ? { ...planned, status: LoyaltyAccountStatus.ACTIVE }
      : planned;
    const lines: EntryLine[] = redeemed.entries.map((entry) => ({
      ...entry,
      clientId: input.clientId,
    }));
    let state: LedgerPlan = redeemed;
    const link = account.clientId === null && input.clientId !== null;
    if (link) {
      state = planClientLink(redeemed);
      lines.push(
        ...state.entries.map((entry) => ({
          ...entry,
          clientId: input.clientId,
        })),
      );
    }
    await this.journal.writeEntries(account, lines, {
      occurredAt: input.occurredAt,
      actor: input.actor,
      locationId: input.locationId,
      orderId: input.orderId,
      bookingId: input.bookingId,
      paymentId: input.paymentId,
    });
    const updated = await this.journal.saveState(
      account.id,
      state,
      link
        ? {
            clientId: input.clientId,
            clientLinkedAt: certificateEntryDate(account, input.occurredAt),
          }
        : {},
    );
    if (policy.redeemed && !input.replacedAmount?.equals(input.amount))
      await this.publisher.publish(policy.redeemed, {
        locationId: input.locationId,
        actor: input.actor,
        subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: account.id },
        data: {
          accountId: account.id,
          amount: input.amount.toFixed(2),
          paymentOperationId: input.paymentOperationId,
        },
      });
    return { account: updated, linkedClient: link };
  }

  /**
   * REDEEM_REVERSAL of a voided payment record. On EXPIRED or VOIDED, or when it falls after the
   * last valid day, the amount is written off right after (see `planCredit`). Removes the client
   * link the payment, or a payment it replaced, made (see `keepClientLink`).
   */
  async reverseRedeem(
    type: LoyaltyAccountType,
    input: ReverseRedeemInput,
  ): Promise<LoyaltyAccountWithLocations> {
    const account = await this.journal.lock(
      ACCOUNT_TYPE_POLICIES[type],
      input.accountId,
    );
    const credited = planCredit(
      account,
      LoyaltyEntryKind.REDEEM_REVERSAL,
      input.amount,
      isPastValidityAt(
        account,
        certificateEntryDate(account, input.occurredAt),
      ),
    );
    const lines: EntryLine[] = [...credited.entries];
    const unlink =
      !input.keepClientLink &&
      (await this.linkMadeOnlyBy(account, [
        input.paymentId,
        ...input.replacedPaymentIds,
      ]));
    if (unlink)
      lines.push({ ...clientLinkEntry(credited.balance), clientId: null });
    await this.journal.writeEntries(account, lines, {
      occurredAt: input.occurredAt,
      actor: input.actor,
      locationId: input.locationId,
      orderId: input.orderId,
      bookingId: input.bookingId,
      paymentId: input.paymentId,
      reason: input.reason,
    });
    return this.journal.saveState(
      account.id,
      credited,
      unlink ? { clientId: null, clientLinkedAt: null } : {},
    );
  }

  /**
   * REFUND of order money back to the account; written off at once on EXPIRED or VOIDED, or when
   * it falls after the last valid day.
   */
  async refund(
    type: LoyaltyAccountType,
    input: RefundToAccountInput,
  ): Promise<LoyaltyAccountWithLocations> {
    const account = await this.journal.lock(
      ACCOUNT_TYPE_POLICIES[type],
      input.accountId,
    );
    const plan = planCredit(
      account,
      LoyaltyEntryKind.REFUND,
      input.amount,
      isPastValidityAt(
        account,
        certificateEntryDate(account, input.occurredAt),
      ),
    );
    await this.journal.writeEntries(account, plan.entries, {
      occurredAt: input.occurredAt,
      actor: input.actor,
      locationId: input.locationId,
      orderId: input.orderId,
      bookingId: input.bookingId,
      paymentId: input.paymentId,
      reason: input.reason,
    });
    return this.journal.saveState(account.id, plan, {});
  }

  // ─── Every type ────────────────────────────────────────────────────────────

  /**
   * Voids every account sold by an order being voided. Each must be untouched: ACTIVE, full
   * balance and only the lines its policy tolerates; otherwise 409 `policy.alreadyUsed` with
   * `{ accountIds }` (certificates first) and nothing changes. Returns the voided accounts.
   */
  async voidForSale(
    input: VoidSaleAccountsInput,
  ): Promise<LoyaltyAccountWithLocations[]> {
    const ids = (
      await this.db.loyaltyAccount.findMany({
        where: { orderId: input.orderId },
        select: { id: true },
      })
    ).map((row) => row.id);
    if (!ids.length) return [];
    const accounts = await this.journal.lockAccounts(ids);
    const entries = await this.db.loyaltyEntry.findMany({
      where: { accountId: { in: ids } },
      select: { accountId: true, kind: true },
    });
    const touched = new Set<string>();
    for (const entry of entries) {
      const account = accounts.get(entry.accountId);
      if (
        account &&
        !ACCOUNT_TYPE_POLICIES[account.type].untouchedKinds.includes(entry.kind)
      )
        touched.add(account.id);
    }
    for (const account of accounts.values())
      if (
        account.status !== LoyaltyAccountStatus.ACTIVE ||
        !account.initialAmount ||
        !account.balance.eq(account.initialAmount)
      )
        touched.add(account.id);
    for (const policy of Object.values(ACCOUNT_TYPE_POLICIES)) {
      const used = [...touched].filter(
        (id) => accounts.get(id)?.type === policy.type,
      );
      if (used.length && policy.alreadyUsed)
        throw new AppException(policy.alreadyUsed, HttpStatus.CONFLICT, {
          accountIds: used.sort(),
        });
    }
    const voided: LoyaltyAccountWithLocations[] = [];
    for (const account of accounts.values()) {
      const result = await this.part(account.type).void(
        account,
        {
          occurredAt: input.occurredAt,
          actor: input.actor,
          locationId: account.soldLocationId,
          orderId: input.orderId,
          reason: input.reason,
        },
        null,
      );
      if (!result) continue;
      voided.push(result);
      const published = ACCOUNT_TYPE_POLICIES[account.type].voidedForSale;
      if (published)
        await this.publisher.publish(published, {
          locationId: account.soldLocationId,
          actor: input.actor,
          subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: account.id },
          data: { accountId: account.id, orderId: input.orderId },
          occurredAt: input.occurredAt,
        });
    }
    return voided;
  }

  /**
   * Manual void (certificate) or «Вернуть» (abonement): VOID of what is left, the refund amount on
   * the last line. The lines are dated `input.occurredAt` (the refund date), not before the latest
   * line of the journal. An already VOIDED account stays as is.
   */
  async voidAccount(
    type: LoyaltyAccountType,
    input: VoidLoyaltyAccountInput,
  ): Promise<LoyaltyAccountChange> {
    const account = await this.journal.lock(
      ACCOUNT_TYPE_POLICIES[type],
      input.accountId,
    );
    const latest = await this.journal.latestOccurredAt(account.id);
    const voided = await this.part(type).void(
      account,
      {
        occurredAt: notBeforeLatestEntry(input.occurredAt, latest),
        actor: input.actor,
        locationId: input.locationId,
        reason: input.reason,
      },
      input.refundAmount,
    );
    return voided
      ? { account: voided, changed: true }
      : { account, changed: false };
  }

  /**
   * Expiry of an ACTIVE account: EXPIRE of what is left (EXPIRED), or USED without a line when
   * nothing is. An abonement keeps the visits held by bookings (`reserved` by counter id) and
   * stays ACTIVE while any are. Nothing changes for other statuses. The lines are dated
   * `meta.occurredAt` or the latest line of the journal, whichever is later.
   */
  async expire(
    type: LoyaltyAccountType,
    accountId: string,
    meta: LoyaltyEntryMeta,
    reserved: ReadonlyMap<string, number> = new Map(),
  ): Promise<LoyaltyAccountChange> {
    const account = await this.journal.lock(
      ACCOUNT_TYPE_POLICIES[type],
      accountId,
    );
    const latest = await this.journal.latestOccurredAt(accountId);
    return this.part(type).expire(
      account,
      { ...meta, occurredAt: certificateExpiryDate(meta.occurredAt, latest) },
      reserved,
    );
  }

  /**
   * Moves the last valid day later. An EXPIRED account gets back what burnt since its last
   * extension and becomes ACTIVE. Not on VOIDED; the new day must be later than the current one
   * (400 CERTIFICATE_EXTEND_NOT_LATER); an abonement whose term has not started - 409
   * ABONEMENT_NOT_STARTED.
   */
  async extend(
    type: LoyaltyAccountType,
    input: ExtendAccountInput,
  ): Promise<LoyaltyAccountWithLocations> {
    const account = await this.journal.lock(
      ACCOUNT_TYPE_POLICIES[type],
      input.accountId,
    );
    if (!account.validUntil)
      throw new AppException(
        ErrorCode.ABONEMENT_NOT_STARTED,
        HttpStatus.CONFLICT,
      );
    const validUntil = TimeUtils.dateOnly(input.validUntil);
    if (validUntil <= account.validUntil)
      throw new AppException(
        ErrorCode.CERTIFICATE_EXTEND_NOT_LATER,
        HttpStatus.BAD_REQUEST,
      );
    return this.part(type).extend(account, validUntil, {
      occurredAt: input.occurredAt,
      actor: input.actor,
      reason: input.reason,
    });
  }

  /**
   * Manual client change with a CLIENT_LINKED line and the reason. A certificate: link or unlink,
   * not on VOIDED (409 CERTIFICATE_VOIDED). An abonement: transfer to another client, only
   * ACTIVE (409 ABONEMENT_CLOSED), never unlinked (400). The same client changes nothing.
   */
  async changeClient(
    type: LoyaltyAccountType,
    input: ChangeAccountClientInput,
  ): Promise<LoyaltyAccountChange> {
    const account = await this.journal.lock(
      ACCOUNT_TYPE_POLICIES[type],
      input.accountId,
    );
    return this.part(type).changeClient(account, input.clientId, {
      occurredAt: input.occurredAt,
      actor: input.actor,
      reason: input.reason,
    });
  }

  /** The client was told the account ends on `validUntil`; the caller holds the account lock. */
  markExpiringNotice(accountId: string, validUntil: Date): Promise<void> {
    return this.journal.markExpiringNotice(accountId, validUntil);
  }

  /**
   * The current client link was made by this payment and still holds only through it: the
   * latest CLIENT_LINKED line names the client and one of `paymentIds` (the voided record or
   * a record it replaced: a replacement keeping the account moves no link line), and no other
   * REDEEM of the client with this account is still active (not followed by its
   * REDEEM_REVERSAL). A manual link after it names no payment and keeps the link.
   */
  private async linkMadeOnlyBy(
    account: LoyaltyAccountWithLocations,
    paymentIds: readonly string[],
  ): Promise<boolean> {
    if (!account.clientId) return false;
    const lastLink = await this.db.loyaltyEntry.findFirst({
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
      this.db.loyaltyEntry.findMany({
        where: {
          accountId: account.id,
          kind: LoyaltyEntryKind.REDEEM,
          clientId: account.clientId,
          paymentId: { notIn: [...paymentIds] },
        },
        select: { paymentId: true },
      }),
      this.db.loyaltyEntry.findMany({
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
}
