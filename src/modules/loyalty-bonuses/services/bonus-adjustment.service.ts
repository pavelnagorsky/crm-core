import {
  BadRequestException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { LoyaltyEntryKind, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { withTransactionRetry } from '../../../shared/database/transactions/transaction-retry.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { BonusLedgerFacade } from '../../loyalty/bonus-ledger.facade.js';
import { BonusAdjustmentKind } from '../enums/bonus-adjustment-kind.enum.js';
import { BonusesAdjusted } from '../events/bonus.events.js';
import { BonusAdjustmentInput } from '../interfaces/bonus-adjustment-input.interface.js';
import { BonusAdjustmentResult } from '../interfaces/bonus-adjustment-result.interface.js';
import { BonusProgramFacade } from '../program/bonus-program.facade.js';
import { bonusAdjustedPayload } from '../rules/bonus-audit.rules.js';
import {
  BONUS_PROGRAM_LOCK,
  BonusProgramService,
} from './bonus-program.service.js';

type Tx = Prisma.TransactionClient;

/** Advisory lock scope of one manual adjustment request: a repeat waits for the first one. */
const BONUS_ADJUSTMENT_LOCK = 'bonus-adjustment';

/**
 * Manual grant and deduction (docs/loyalty-stage2-api.md, section 8): one transaction per request,
 * a line per client (GRANT, or DEDUCT cut to the balance with `requestedAmount`), and
 * `loyalty.bonuses-adjusted` with its audit entry per account. The SMS of a GRANT with `notify`
 * goes from the notice subscriber. A repeat of the key finds the lines of the first request and
 * returns their result.
 */
@Injectable()
export class BonusAdjustmentService {
  constructor(
    private readonly db: DatabaseService,
    private readonly programs: BonusProgramFacade,
    private readonly programService: BonusProgramService,
    private readonly ledger: BonusLedgerFacade,
    private readonly clients: ClientsService,
    private readonly clientNotifications: ClientNotificationsFacade,
    private readonly publisher: DomainEventPublisher,
  ) {}

  async adjust(
    brandId: string,
    input: BonusAdjustmentInput,
    actor: AuditActor,
    now = new Date(),
  ): Promise<BonusAdjustmentResult> {
    const locale = await this.programService.locale(brandId);
    if (!locale.locationIds.includes(input.locationId))
      throw new BadRequestException('Select an active location of this brand');
    const contacts = await this.clients.contactsInBrand(
      brandId,
      input.clientIds,
    );
    if (contacts.size !== new Set(input.clientIds).size)
      throw new NotFoundException('Client not found');
    const smsReady =
      input.notify &&
      (await this.clientNotifications.smsReady(input.locationId));
    // Accounts are created in client id order, so two bulk requests never wait on each other.
    const ordered = [...new Set(input.clientIds)].sort();
    const { items, replayed } = await withTransactionRetry(
      'bonus-adjustment',
      () =>
        this.db.$transaction(
          async (tx) => {
            await AdvisoryLock.xact(
              tx,
              BONUS_ADJUSTMENT_LOCK,
              `${brandId}:${input.idempotencyKey}`,
            );
            await AdvisoryLock.xactShared(tx, BONUS_PROGRAM_LOCK, brandId);
            const program = await this.programs.find(brandId, tx);
            if (!program?.enabled)
              throw new AppException(
                ErrorCode.BONUS_PROGRAM_DISABLED,
                HttpStatus.CONFLICT,
              );
            const locked = await this.ledger.lockBonusAccounts(
              tx,
              brandId,
              input.clientIds,
            );
            const replay = await this.ledger.keyedBonusEntries(
              tx,
              brandId,
              input.idempotencyKey,
            );
            if (replay.length) {
              const byClient = new Map(
                replay.map((entry) => [entry.clientId, entry]),
              );
              const items = input.clientIds.map((clientId) => {
                const entry = byClient.get(clientId);
                return {
                  clientId,
                  amount: Math.abs(entry?.amount ?? 0),
                  balance:
                    entry?.balanceAfter ?? locked.get(clientId)?.balance ?? 0,
                };
              });
              return { items, replayed: true };
            }
            const byClient = new Map<
              string,
              BonusAdjustmentResult['items'][number]
            >();
            for (const clientId of ordered)
              byClient.set(
                clientId,
                await this.adjustOne(
                  tx,
                  brandId,
                  clientId,
                  input,
                  actor,
                  locale.currency,
                  now,
                  contacts,
                ),
              );
            return {
              items: input.clientIds.map((clientId) => byClient.get(clientId)!),
              replayed: false,
            };
          },
          { timeout: 60_000 },
        ),
    );
    // A repeat of the key sent nothing: the first request queued its messages.
    if (replayed) return { items, smsQueued: 0, smsSkipped: 0 };
    const withPhone = input.clientIds.filter((id) =>
      contacts.get(id)?.phone?.trim(),
    ).length;
    const smsQueued = smsReady ? withPhone : 0;
    return {
      items,
      smsQueued,
      smsSkipped: input.notify ? input.clientIds.length - smsQueued : 0,
    };
  }

  private async adjustOne(
    tx: Tx,
    brandId: string,
    clientId: string,
    input: BonusAdjustmentInput,
    actor: AuditActor,
    currency: string,
    now: Date,
    contacts: Map<string, { firstName: string; lastName: string }>,
  ): Promise<BonusAdjustmentResult['items'][number]> {
    const grant = input.kind === BonusAdjustmentKind.GRANT;
    const result = await this.ledger.writeBonusLines(tx, {
      brandId,
      clientId,
      currency,
      lines: [
        {
          kind: grant ? LoyaltyEntryKind.GRANT : LoyaltyEntryKind.DEDUCT,
          amount: grant ? input.amount : -input.amount,
          idempotencyKey: input.idempotencyKey,
        },
      ],
      meta: {
        occurredAt: now,
        actor,
        locationId: input.locationId,
        reason: input.reason,
      },
    });
    const amount = result.lines[0]?.amount ?? 0;
    if (result.accountId && amount !== 0)
      await this.publisher.publish(tx, BonusesAdjusted, {
        brandId,
        locationId: input.locationId,
        actor,
        subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: result.accountId },
        data: {
          accountId: result.accountId,
          kind: input.kind,
          amount: Math.abs(amount),
          balance: result.balance,
          notify: input.notify,
        },
        audit: {
          entityType: AuditEntity.LOYALTY_ACCOUNT,
          entityId: result.accountId,
          eventType: AuditEvent.BONUS_ADJUSTED,
          actionType: AuditActionType.MODIFY,
          payload: bonusAdjustedPayload(
            contacts.get(clientId)!,
            result.balance - amount,
            result.balance,
            input.reason,
          ),
        },
      });
    return { clientId, amount: Math.abs(amount), balance: result.balance };
  }
}
