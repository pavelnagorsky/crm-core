import { HttpStatus, Injectable } from '@nestjs/common';
import { LoyaltyAccountStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyLedgerFacade } from '../../loyalty/loyalty-ledger.facade.js';
import { certificateToday } from '../../loyalty/rules/certificate-validity.rules.js';
import { OrdersFacade } from '../../orders/orders.facade.js';
import { PaymentsFacade } from '../../payments/payments.facade.js';
import { LOYALTY_CABINET_TRANSACTION } from '../constants/loyalty-cabinet.constants.js';
import { AccountOperationsPolicy } from '../interfaces/account-operations-policy.interface.js';
import { ChangeAccountClientCommand } from '../interfaces/change-account-client-command.interface.js';
import { ExtendAccountCommand } from '../interfaces/extend-account-command.interface.js';
import { VoidAccountCommand } from '../interfaces/void-account-command.interface.js';
import { assertExtendTarget } from '../rules/account-extend.rules.js';
import { LoyaltyAccountEventsService } from './loyalty-account-events.service.js';

type Tx = Prisma.TransactionClient;

/**
 * Cabinet operations every account type has, one implementation for all (docs/refactoring-plan.md,
 * D6): the client, the term, the void with a refund. Each runs in one transaction under the lock of
 * the account and publishes its event with the audit entry; what differs per type comes from its
 * policy. A type adds its own steps to the transaction with `then` (an abonement takes its future
 * bookings off), which runs only when the account changed and returns what the caller reports.
 */
@Injectable()
export class AccountOperationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly ledger: LoyaltyLedgerFacade,
    private readonly orders: OrdersFacade,
    private readonly payments: PaymentsFacade,
    private readonly events: LoyaltyAccountEventsService,
  ) {}

  /** The account locked FOR UPDATE; 404 `notFound` of the policy for an unknown one, another type or another brand's. */
  async lockOwned(
    tx: Tx,
    policy: AccountOperationsPolicy,
    brandId: string,
    accountId: string,
  ): Promise<LoyaltyAccountWithLocations> {
    const account = (await this.ledger.lockAccounts(tx, [accountId])).get(
      accountId,
    );
    if (
      !account ||
      account.brandId !== brandId ||
      account.type !== policy.ledger.type
    )
      throw new AppException(policy.ledger.notFound, HttpStatus.NOT_FOUND, {
        accountId,
      });
    return account;
  }

  /**
   * Links the account to another client of the brand, or unlinks it (null): a CLIENT_LINKED line
   * with the reason and the event. The same client changes nothing; `then` does not run.
   */
  async changeClient<T>(
    policy: AccountOperationsPolicy,
    command: ChangeAccountClientCommand,
    then?: (tx: Tx) => Promise<T>,
  ): Promise<T | null> {
    const { brandId, accountId, client, reason, actor } = command;
    return this.db.$transaction(async (tx) => {
      const before = await this.lockOwned(tx, policy, brandId, accountId);
      const previous = before.clientId
        ? await tx.client.findUnique({
            where: { id: before.clientId },
            select: { firstName: true, lastName: true },
          })
        : null;
      const change = await this.ledger.changeClient(tx, policy.ledger.type, {
        accountId,
        clientId: client?.id ?? null,
        reason,
        occurredAt: new Date(),
        actor,
      });
      if (!change.changed) return null;
      const result = then ? await then(tx) : null;
      await this.events.publish(
        tx,
        before,
        actor,
        policy.clientChanged(before, previous, client, reason),
      );
      return result;
    }, LOYALTY_CABINET_TRANSACTION);
  }

  /**
   * Moves the last valid day later: not before today in the account zone, at most 3 years ahead
   * (checked before the lock). An expired account gets back what burnt and becomes ACTIVE.
   */
  async extend(
    policy: AccountOperationsPolicy,
    command: ExtendAccountCommand,
  ): Promise<void> {
    const { brandId, account, validUntil, reason, actor } = command;
    const now = new Date();
    assertExtendTarget(validUntil, certificateToday(now, account.timezone));
    await this.db.$transaction(async (tx) => {
      const before = await this.lockOwned(tx, policy, brandId, account.id);
      const after = await this.ledger.extend(tx, policy.ledger.type, {
        accountId: account.id,
        validUntil,
        reason,
        occurredAt: now,
        actor,
      });
      await this.events.publish(
        tx,
        before,
        actor,
        policy.extended(before, after, validUntil, reason),
      );
    }, LOYALTY_CABINET_TRANSACTION);
  }

  /**
   * Voids what is left, with an optional refund (docs/loyalty-stage1-api.md, «Аннулирование»;
   * docs/loyalty-stage3-api.md, section 7). The refund amount is written on the last VOID line,
   * dated the refund day, with payment tracking on or off. Where the sale location tracks
   * payments the refund also goes to the payment journal as a REFUND of the sale order in the
   * same transaction, split by how the sale was paid (`refundSplit`), for the part the payment
   * marks cover; the rest goes back unmarked, with no journal record. Never more than the
   * balance or the price (`policy.assertRefund`), never refused by the marks. A retry
   * with the same key, or an account voided already, changes nothing; `then` does not run.
   * Lock order: payment key, sale order, the account, then what `then` locks.
   */
  async voidWithRefund<T>(
    policy: AccountOperationsPolicy,
    command: VoidAccountCommand,
    then?: (tx: Tx) => Promise<T>,
  ): Promise<T | null> {
    const { account, amount, actor, reason } = command;
    const refunded = amount?.gt(0) ? amount : null;
    const journal = command.tracked && refunded !== null;
    return this.db.$transaction(async (tx) => {
      let currency = account.currency;
      if (journal) {
        const replay = await this.payments.lockKeyForReplay(
          tx,
          account.soldLocationId,
          command.idempotencyKey,
          command.requestHash,
        );
        if (replay) return null;
        currency = (
          await this.orders.lockSaleOrder(
            tx,
            account.soldLocationId,
            account.orderId,
          )
        ).currency;
      }
      const before = await this.lockOwned(
        tx,
        policy,
        command.brandId,
        account.id,
      );
      if (amount && before.status !== LoyaltyAccountStatus.VOIDED)
        policy.assertRefund(before, amount);
      const voided = await this.ledger.voidAccount(tx, policy.ledger.type, {
        accountId: account.id,
        reason,
        occurredAt: command.refundAt,
        refundAmount: refunded,
        locationId: null,
        actor,
      });
      if (!voided.changed) return null;
      const result = then ? await then(tx) : null;
      if (journal && refunded)
        await this.payments.refundMarked(tx, {
          locationId: account.soldLocationId,
          orderId: account.orderId,
          bookingId: null,
          currency,
          amount: refunded,
          occurredAt: command.refundAt,
          reason,
          idempotencyKey: command.idempotencyKey,
          requestHash: command.requestHash,
          orderReturnId: null,
          actor,
        });
      await this.events.publish(
        tx,
        before,
        actor,
        policy.voided(before, reason, amount, currency),
      );
      return result;
    }, LOYALTY_CABINET_TRANSACTION);
  }
}
