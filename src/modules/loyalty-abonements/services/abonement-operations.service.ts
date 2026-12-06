import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AbonementCounterMode,
  AuditEvent,
  LoyaltyAccountStatus,
  LoyaltyEntryKind,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { BookingsFacade } from '../../bookings/bookings.facade.js';
import { AbonementReleasePreviewItem } from '../../bookings/interfaces/abonement-release-preview-item.interface.js';
import { ReleasedAbonementBooking } from '../../bookings/interfaces/released-abonement-booking.interface.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { ExtendCertificateDto } from '../../loyalty-certificates/dto/extend-certificate.dto.js';
import { LoyaltyAccountEventsService } from '../../loyalty-cabinet/services/loyalty-account-events.service.js';
import { AccountOperationsService } from '../../loyalty-cabinet/services/account-operations.service.js';
import { accountPublication } from '../../loyalty-cabinet/rules/account-publication.rules.js';
import { LOYALTY_CABINET_TRANSACTION } from '../../loyalty-cabinet/constants/loyalty-cabinet.constants.js';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { AbonementLedgerService } from '../../loyalty/services/abonement-ledger.service.js';
import { RefundSplitPreview } from '../../payments/interfaces/refund-split-preview.interface.js';
import { PaymentsFacade } from '../../payments/payments.facade.js';
import { resolvePaymentDate } from '../../payments/rules/payment-occurred-at.rules.js';
import { isMoneyTracked } from '../../payments/rules/payment-tracking.rules.js';
import { AbonementReleasePreviewRequestDto } from '../dto/abonement-release-preview-request.dto.js';
import { ChangeAbonementClientDto } from '../dto/change-abonement-client.dto.js';
import { EndAbonementFreezeDto } from '../dto/end-abonement-freeze.dto.js';
import { FreezeAbonementDto } from '../dto/freeze-abonement.dto.js';
import { RefundAbonementDto } from '../dto/refund-abonement.dto.js';
import { WriteOffAbonementDto } from '../dto/write-off-abonement.dto.js';
import { AbonementReleaseOperation } from '../enums/abonement-release-operation.enum.js';
import {
  AbonementFrozen,
  AbonementVisitWrittenOff,
} from '../events/abonement.events.js';
import { AbonementOperationResult } from '../interfaces/abonement-operation-result.interface.js';
import { AbonementRefundPreview } from '../interfaces/abonement-refund-preview.interface.js';
import { AbonementUsedVisit } from '../interfaces/abonement-used-visit.interface.js';
import {
  frozenPayload,
  writtenOffPayload,
} from '../rules/abonement-audit.rules.js';
import {
  assertRefundWithinPrice,
  refundAmounts,
  refundRequestHash,
} from '../rules/abonement-refund.rules.js';
import { netVisitsByItem } from '../rules/abonement-reserve.rules.js';
import { ABONEMENT_OPERATIONS_POLICY } from '../policies/abonement-operations.policy.js';
import { AbonementReadService } from './abonement-read.service.js';

type Tx = Prisma.TransactionClient;

const POLICY = ABONEMENT_OPERATIONS_POLICY;
const ZERO = new Prisma.Decimal(0);

/**
 * Manual operations on an abonement (docs/loyalty-stage3-api.md, sections 6 and 7): freeze and
 * its early end, transfer to another client, extension, write-off by hand, «Вернуть». Each runs in
 * one transaction under the lock of the abonement and publishes its event with the audit entry.
 * The future bookings the abonement no longer covers are listed in the same transaction
 * (`releasedBookings`); bookings take them off it on the event (docs/refactoring-plan.md, D10).
 */
@Injectable()
export class AbonementOperationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly operations: AccountOperationsService,
    private readonly loyalty: LoyaltyFacade,
    private readonly ledger: AbonementLedgerService,
    private readonly bookings: BookingsFacade,
    private readonly clients: ClientsService,
    private readonly locations: LocationService,
    private readonly payments: PaymentsFacade,
    private readonly reads: AbonementReadService,
    private readonly events: LoyaltyAccountEventsService,
  ) {}

  /** The future bookings an operation would take off the abonement now. */
  async releasePreview(
    brandId: string,
    accountId: string,
    dto: AbonementReleasePreviewRequestDto,
  ): Promise<AbonementReleasePreviewItem[]> {
    await this.reads.findRow(brandId, accountId);
    if (dto.operation !== AbonementReleaseOperation.FREEZE)
      return this.bookings.previewAbonementRelease(accountId, {});
    if (!dto.from || !dto.to)
      throw new AppException(
        ErrorCode.VALIDATION_ERROR,
        HttpStatus.BAD_REQUEST,
        [
          {
            field: dto.from ? 'to' : 'from',
            error: 'from and to are required for FREEZE',
          },
        ],
      );
    return this.bookings.previewAbonementRelease(accountId, {
      from: dto.from,
      to: dto.to,
    });
  }

  /**
   * A freeze: the last day moves later by its days (FREEZE), the bookings on its days leave the
   * abonement. 409 ABONEMENT_NOT_STARTED, ABONEMENT_FREEZE_DISABLED, ABONEMENT_FREEZE_OVERLAP,
   * ABONEMENT_FREEZE_LIMIT, ABONEMENT_FREEZE_DAYS_LIMIT, ABONEMENT_CLOSED.
   */
  async freeze(
    brandId: string,
    accountId: string,
    dto: FreezeAbonementDto,
    actor: AuditActor,
  ): Promise<AbonementOperationResult> {
    await this.reads.findRow(brandId, accountId);
    const reason = dto.reason?.trim() || null;
    const now = new Date();
    const releasedBookings = await this.db.$transaction(async (tx) => {
      const before = await this.operations.lockOwned(
        tx,
        POLICY,
        brandId,
        accountId,
      );
      const result = await this.ledger.freeze(tx, {
        accountId,
        startDate: dto.startDate,
        endDate: dto.endDate,
        reason,
        occurredAt: now,
        actor,
      });
      const released = await this.releasing(tx, accountId, {
        from: dto.startDate,
        to: dto.endDate,
      });
      await this.publishFrozen(
        tx,
        before,
        result.account,
        result.freeze,
        reason,
        actor,
      );
      return released;
    }, LOYALTY_CABINET_TRANSACTION);
    return this.result(brandId, accountId, releasedBookings);
  }

  /**
   * Early end of a freeze, or its cancel before it began (`endDate` = its start - 1): the last
   * day moves back by the days not used. Bookings released by the freeze stay released.
   */
  async endFreeze(
    brandId: string,
    accountId: string,
    freezeId: string,
    dto: EndAbonementFreezeDto,
    actor: AuditActor,
  ): Promise<AbonementOperationResult> {
    await this.reads.findRow(brandId, accountId);
    const now = new Date();
    await this.db.$transaction(async (tx) => {
      const before = await this.operations.lockOwned(
        tx,
        POLICY,
        brandId,
        accountId,
      );
      const result = await this.ledger.endFreeze(tx, {
        accountId,
        freezeId,
        endDate: dto.endDate,
        occurredAt: now,
        actor,
      });
      if (result.changed)
        await this.publishFrozen(
          tx,
          before,
          result.account,
          result.freeze,
          null,
          actor,
        );
    }, LOYALTY_CABINET_TRANSACTION);
    return this.result(brandId, accountId, []);
  }

  /**
   * Hands the abonement over to another client of the brand: visits, term and freezes go with it,
   * its future bookings stay with the previous client and leave the abonement. Only ACTIVE (409
   * ABONEMENT_CLOSED); the same client changes nothing.
   */
  async changeClient(
    brandId: string,
    accountId: string,
    dto: ChangeAbonementClientDto,
    actor: AuditActor,
  ): Promise<AbonementOperationResult> {
    await this.reads.findRow(brandId, accountId);
    const client = await this.clients.findInBrand(brandId, dto.clientId);
    const releasedBookings = await this.operations.changeClient(
      POLICY,
      { brandId, accountId, client, reason: dto.reason?.trim() || null, actor },
      (tx) => this.releasing(tx, accountId, {}),
    );
    return this.result(brandId, accountId, releasedBookings ?? []);
  }

  /**
   * A later last day, as for a certificate: not before today and at most 3 years ahead. An
   * expired abonement gets back the visits that burnt (EXTEND) and becomes ACTIVE. 409
   * ABONEMENT_NOT_STARTED, ABONEMENT_CLOSED (VOIDED); 400 CERTIFICATE_EXTEND_NOT_LATER.
   */
  async extend(
    brandId: string,
    accountId: string,
    dto: ExtendCertificateDto,
    actor: AuditActor,
  ): Promise<AbonementOperationResult> {
    const row = await this.reads.findRow(brandId, accountId);
    if (!row.validUntil)
      throw new AppException(
        ErrorCode.ABONEMENT_NOT_STARTED,
        HttpStatus.CONFLICT,
      );
    await this.operations.extend(POLICY, {
      brandId,
      account: row,
      validUntil: dto.validUntil,
      reason: dto.reason.trim(),
      actor,
    });
    return this.result(brandId, accountId, []);
  }

  /**
   * Write-off by hand (WRITE_OFF) of free visits of a counter (balance less the visits held by
   * bookings): 409 ABONEMENT_NOT_ENOUGH_VISITS `{ free }`. A retry with the same key returns
   * the card without a second write-off: the WRITE_OFF line keeps the key.
   */
  async writeOff(
    brandId: string,
    accountId: string,
    dto: WriteOffAbonementDto,
    actor: AuditActor,
  ): Promise<AbonementOperationResult> {
    const row = await this.reads.findRow(brandId, accountId);
    const counter = dto.counterId
      ? row.counters.find((item) => item.id === dto.counterId)
      : row.abonement?.counterMode === AbonementCounterMode.SHARED
        ? row.counters[0]
        : undefined;
    if (!counter)
      throw new AppException(
        ErrorCode.VALIDATION_ERROR,
        HttpStatus.BAD_REQUEST,
        [
          {
            field: 'counterId',
            error: dto.counterId
              ? 'counterId is not a counter of this abonement'
              : 'counterId is required for a per-service abonement',
          },
        ],
      );
    const reason = dto.reason.trim();
    await this.db.$transaction(async (tx) => {
      const before = await this.operations.lockOwned(
        tx,
        POLICY,
        brandId,
        accountId,
      );
      if (await this.ledger.writeOffDone(tx, accountId, dto.idempotencyKey))
        return;
      const { byCounter: reserved } = await this.loyalty.abonementReserve(
        [accountId],
        { tx },
      );
      const after = await this.ledger.writeOff(tx, {
        accountId,
        counterId: counter.id,
        visits: dto.visits,
        reserved: reserved.get(counter.id) ?? 0,
        reason,
        locationId: null,
        occurredAt: new Date(),
        idempotencyKey: dto.idempotencyKey,
        actor,
      });
      const { balance } = await tx.abonementCounter.findUniqueOrThrow({
        where: { id: counter.id },
        select: { balance: true },
      });
      await this.events.publish(
        tx,
        before,
        actor,
        accountPublication(
          AbonementVisitWrittenOff,
          {
            accountId,
            counterId: counter.id,
            visits: -dto.visits,
            balance,
            bookingId: null,
          },
          {
            eventType: AuditEvent.ABONEMENT_WRITTEN_OFF,
            payload: writtenOffPayload(
              before,
              after,
              row.abonement?.counterMode === AbonementCounterMode.PER_SERVICE
                ? counter.title
                : null,
              reason,
            ),
          },
        ),
      );
    }, LOYALTY_CABINET_TRANSACTION);
    return this.result(brandId, accountId, []);
  }

  /**
   * How a refund of `amount` at «Вернуть» would go to the payments of the sale: the same split
   * as the refund makes. Null where the sale location does not track payments.
   */
  async refundSplit(
    brandId: string,
    accountId: string,
    amount: string,
  ): Promise<RefundSplitPreview | null> {
    const row = await this.reads.findRow(brandId, accountId);
    const tracking = await this.locations.getPaymentTracking(
      row.soldLocationId,
    );
    if (!isMoneyTracked(tracking)) return null;
    return this.payments.refundSplit(row.orderId, MoneyUtils.decimal(amount));
  }

  /** What «Вернуть» offers: the price, the used visits and the two suggested amounts. */
  async refundPreview(
    brandId: string,
    accountId: string,
  ): Promise<AbonementRefundPreview> {
    const row = await this.reads.findRow(brandId, accountId);
    const price = row.abonement?.price ?? ZERO;
    const [used, tracking, released] = await Promise.all([
      this.usedVisits(accountId, row.counters),
      this.locations.getPaymentTracking(row.soldLocationId),
      row.status === LoyaltyAccountStatus.VOIDED
        ? Promise.resolve([])
        : this.bookings.previewAbonementRelease(accountId, {}),
    ]);
    return {
      price,
      ...refundAmounts(price, used),
      maxAmount: price,
      trackingEnabled: isMoneyTracked(tracking),
      releasedBookings: released.map((item) => ({
        bookingId: item.bookingId,
        startAt: item.startAt,
        serviceTitle: item.serviceTitle,
      })),
    };
  }

  /**
   * «Вернуть»: VOID of what is left (an abonement without visits gets a zero VOID line), status
   * VOIDED, future bookings leave it. The amount (if above 0) is written on the VOID line with
   * payment tracking on or off and dated the refund day; where the sale location tracks payments
   * it is also a REFUND of the sale order. The seller loses the same share of the commission.
   * It cannot be undone; an abonement already VOIDED returns 200 without changes.
   */
  async refund(
    brandId: string,
    accountId: string,
    dto: RefundAbonementDto,
    actor: AuditActor,
  ): Promise<AbonementOperationResult> {
    const row = await this.reads.findRow(brandId, accountId);
    if (row.status === LoyaltyAccountStatus.VOIDED)
      return this.result(brandId, accountId, []);
    const price = row.abonement?.price ?? ZERO;
    const amount = MoneyUtils.decimal(dto.amount);
    const reason = dto.reason.trim();
    assertRefundWithinPrice(amount, price);
    const tracked = isMoneyTracked(
      await this.locations.getPaymentTracking(row.soldLocationId),
    );
    const now = new Date();
    const { timezone } = await this.locations.getLocale(row.soldLocationId);
    const refundAt = resolvePaymentDate(dto.occurredAt, timezone, now) ?? now;
    const requestHash = refundRequestHash({
      accountId,
      reason,
      amount,
      occurredAt: dto.occurredAt ?? null,
    });
    const releasedBookings = await this.operations.voidWithRefund(
      POLICY,
      {
        brandId,
        account: row,
        reason,
        amount,
        tracked,
        refundAt,
        idempotencyKey: dto.idempotencyKey,
        requestHash,
        actor,
      },
      (tx) => this.releasing(tx, accountId, {}),
    );
    return this.result(brandId, accountId, releasedBookings ?? []);
  }

  /**
   * The future bookings the operation takes off the abonement, read in its transaction before
   * commit; the bookings themselves follow its event.
   */
  private async releasing(
    tx: Tx,
    accountId: string,
    range: { from?: string; to?: string },
  ): Promise<ReleasedAbonementBooking[]> {
    const items = await this.bookings.previewAbonementRelease(
      accountId,
      range,
      tx,
    );
    return items.map(({ bookingId, startAt, serviceTitle }) => ({
      bookingId,
      startAt,
      serviceTitle,
    }));
  }

  /** The card after an operation. */
  private async result(
    brandId: string,
    accountId: string,
    releasedBookings: ReleasedAbonementBooking[],
  ): Promise<AbonementOperationResult> {
    return {
      view: await this.reads.detail(brandId, accountId),
      releasedBookings,
    };
  }

  /** `loyalty.abonement-frozen` with the audit entry, for a freeze and for its early end. */
  private async publishFrozen(
    tx: Tx,
    before: LoyaltyAccountWithLocations,
    after: LoyaltyAccountWithLocations,
    freeze: { id: string; startDate: Date; endDate: Date; days: number },
    reason: string | null,
    actor: AuditActor,
  ): Promise<void> {
    await this.events.publish(
      tx,
      before,
      actor,
      accountPublication(
        AbonementFrozen,
        {
          accountId: before.id,
          freezeId: freeze.id,
          startDate: TimeUtils.dateOnlyStr(freeze.startDate),
          endDate: TimeUtils.dateOnlyStr(freeze.endDate),
          validUntil: after.validUntil
            ? TimeUtils.dateOnlyStr(after.validUntil)
            : '',
        },
        {
          eventType: AuditEvent.ABONEMENT_FROZEN,
          payload: frozenPayload(before, after, freeze, reason),
        },
      ),
    );
  }

  /**
   * The visits that stay used: net VISIT lines by booking item at the item `listPrice`, and
   * manual write-offs at the counter visit price, each with the money its lines took.
   */
  private async usedVisits(
    accountId: string,
    counters: readonly { id: string; visitPrice: Prisma.Decimal }[],
  ): Promise<AbonementUsedVisit[]> {
    const lines = await this.db.loyaltyEntry.findMany({
      where: {
        accountId,
        kind: {
          in: [
            LoyaltyEntryKind.VISIT,
            LoyaltyEntryKind.VISIT_REVERSAL,
            LoyaltyEntryKind.WRITE_OFF,
          ],
        },
      },
      select: {
        kind: true,
        amount: true,
        value: true,
        counterId: true,
        bookingItemId: true,
      },
    });
    const visitPrice = (counterId: string | null) =>
      counters.find((counter) => counter.id === counterId)?.visitPrice ?? ZERO;
    const used: AbonementUsedVisit[] = [];
    const visitLines = lines.filter(
      (line) => line.kind !== LoyaltyEntryKind.WRITE_OFF,
    );
    const net = netVisitsByItem(visitLines);
    const itemIds = [...net]
      .filter(([, visits]) => visits > 0)
      .map(([id]) => id);
    const listPrice = await this.bookings.itemListPrices(itemIds);
    for (const itemId of itemIds) {
      const itemLines = visitLines.filter(
        (line) => line.bookingItemId === itemId,
      );
      used.push({
        visits: net.get(itemId) ?? 0,
        value: itemLines.reduce(
          (sum, line) => sum.minus(line.value ?? 0),
          ZERO,
        ),
        regularPrice:
          listPrice.get(itemId) ?? visitPrice(itemLines[0]?.counterId ?? null),
      });
    }
    // Lines of an item that was removed from its booking keep their counter, not the item.
    const orphan = visitLines.filter((line) => !line.bookingItemId);
    const orphanVisits = -orphan.reduce(
      (sum, line) => sum + line.amount.toNumber(),
      0,
    );
    if (orphanVisits > 0)
      used.push({
        visits: orphanVisits,
        value: orphan.reduce((sum, line) => sum.minus(line.value ?? 0), ZERO),
        regularPrice: visitPrice(orphan[0]?.counterId ?? null),
      });
    for (const line of lines)
      if (line.kind === LoyaltyEntryKind.WRITE_OFF)
        used.push({
          visits: -line.amount.toNumber(),
          value: (line.value ?? ZERO).neg(),
          regularPrice: visitPrice(line.counterId),
        });
    return used;
  }
}
