import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { LoyaltyAccountStatus, Prisma } from '@prisma/client';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { LoyaltyLedgerFacade } from '../../loyalty/loyalty-ledger.facade.js';
import {
  LOYALTY_CABINET_TRANSACTION,
  LOYALTY_EXPIRY_HANDLERS,
} from '../constants/loyalty-cabinet.constants.js';
import { RemindExpiryResponseDto } from '../dto/remind-expiry-response.dto.js';
import { LoyaltyExpiryHandler } from '../interfaces/loyalty-expiry-handler.interface.js';

/** Why one account got no reminder. */
type Skip = 'LOYALTY_REMINDER_NO_PHONE' | 'LOYALTY_REMINDER_NOT_ACTIVE';

/**
 * «Напомнить»: the staff reminds clients that their certificate or abonement ends soon, one or
 * many accounts in one request. The message is the one of the automatic notice (the handler
 * publishes the same event). Every account is its own short transaction, so one refusal does not
 * stop the rest; the request is stored by its `Idempotency-Key`, a repeat gets the first answer
 * and sends nothing. The manual reminder is always sent: the staff decides.
 */
@Injectable()
export class LoyaltyExpiryRemindersService {
  private readonly logger = new Logger(LoyaltyExpiryRemindersService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly ledger: LoyaltyLedgerFacade,
    @Inject(LOYALTY_EXPIRY_HANDLERS)
    private readonly handlers: readonly LoyaltyExpiryHandler[],
  ) {}

  async request(
    brandId: string,
    idempotencyKey: string,
    accountIds: readonly string[],
    actor: AuditActor,
  ): Promise<RemindExpiryResponseDto> {
    const first = await this.claim(brandId, idempotencyKey);
    if (first.replay) return first.replay;
    try {
      const response: RemindExpiryResponseDto = { done: [], skipped: [] };
      for (const accountId of accountIds) {
        const skip = await this.remindOne(brandId, accountId, actor);
        if (skip === null) response.done.push(accountId);
        else response.skipped.push({ id: accountId, reason: skip });
      }
      await this.db.loyaltyExpiryReminderRequest.update({
        where: { id: first.id },
        data: { response: response as unknown as Prisma.InputJsonValue },
      });
      return response;
    } catch (error) {
      await this.db.loyaltyExpiryReminderRequest.delete({
        where: { id: first.id },
      });
      throw error;
    }
  }

  /** Stores the key; a key already stored returns its answer, or 409 while the first request is still running. */
  private async claim(
    brandId: string,
    idempotencyKey: string,
  ): Promise<
    { id: string; replay: null } | { id: null; replay: RemindExpiryResponseDto }
  > {
    try {
      const row = await this.db.loyaltyExpiryReminderRequest.create({
        data: { brandId, idempotencyKey },
        select: { id: true },
      });
      return { id: row.id, replay: null };
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== 'P2002'
      )
        throw error;
      const stored = await this.db.loyaltyExpiryReminderRequest.findUnique({
        where: { brandId_idempotencyKey: { brandId, idempotencyKey } },
        select: { response: true },
      });
      if (!stored?.response)
        throw new AppException(
          ErrorCode.LOYALTY_REMINDER_IN_PROGRESS,
          HttpStatus.CONFLICT,
        );
      return {
        id: null,
        replay: stored.response as unknown as RemindExpiryResponseDto,
      };
    }
  }

  /** Null when the client was reminded; the reason otherwise. A failure of one account is logged and skipped. */
  private async remindOne(
    brandId: string,
    accountId: string,
    actor: AuditActor,
  ): Promise<Skip | 'LOYALTY_REMINDER_FAILED' | null> {
    try {
      return await this.db.$transaction(
        () => this.remindLocked(brandId, accountId, actor),
        LOYALTY_CABINET_TRANSACTION,
      );
    } catch (error) {
      this.logger.error(
        `expiry reminder failed: accountId=${accountId}`,
        error instanceof Error ? error.stack : String(error),
      );
      return 'LOYALTY_REMINDER_FAILED';
    }
  }

  private async remindLocked(
    brandId: string,
    accountId: string,
    actor: AuditActor,
  ): Promise<Skip | null> {
    requireTransaction();
    const account = (await this.ledger.lockAccounts([accountId])).get(
      accountId,
    );
    const handler = this.handlers.find(
      (candidate) => candidate.type === account?.type,
    );
    if (
      !account ||
      !handler ||
      account.brandId !== brandId ||
      account.status !== LoyaltyAccountStatus.ACTIVE
    )
      return 'LOYALTY_REMINDER_NOT_ACTIVE';
    const client = account.clientId
      ? await this.db.client.findUnique({
          where: { id: account.clientId },
          select: { phone: true },
        })
      : null;
    if (!client?.phone) return 'LOYALTY_REMINDER_NO_PHONE';
    if (!(await handler.remind(account, actor)))
      return 'LOYALTY_REMINDER_NOT_ACTIVE';
    await this.db.loyaltyAccount.update({
      where: { id: accountId },
      data: { expiryReminderSentAt: new Date() },
    });
    return null;
  }
}
