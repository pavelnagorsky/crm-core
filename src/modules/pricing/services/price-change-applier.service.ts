import { Injectable } from '@nestjs/common';
import { Prisma, PriceChangeStatus } from '@prisma/client';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { PRICE_CHANGE_AUDIT } from '../constants/price-change-audit.constants.js';
import { PriceChangeApplied } from '../events/price-change.events.js';
import { PriceChangeApplyResult } from '../interfaces/price-change-apply-result.interface.js';
import { PriceChangeItemMark } from '../interfaces/price-change-item-mark.interface.js';
import { PriceChangeWrite } from '../interfaces/price-change-write.interface.js';
import { priceChangeCatalogCache } from '../rules/price-change-cache.rules.js';
import { applyDecision } from '../rules/service-price-change-apply.rules.js';
import { PriceChangeStore } from './price-change-store.service.js';

/** The actor of changes that come into force by the schedule. */
export const PRICE_CHANGE_SYSTEM_ACTOR: AuditActor = {
  name: 'Система',
  role: AuditActorRole.SYSTEM,
};

/**
 * Moves a scheduled change of either catalog into the stored prices. Always runs inside a
 * transaction that holds the location lock (`PriceChangeLock`).
 */
@Injectable()
export class PriceChangeApplier {
  /** Changes applied by `applyDue` in a transaction, until `takeDueApplied` hands them out. */
  private readonly dueByTx = new WeakMap<
    Prisma.TransactionClient,
    PriceChangeApplyResult[]
  >();

  constructor(
    private readonly store: PriceChangeStore,
    private readonly locations: LocationService,
    private readonly cache: AppCacheService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  /**
   * Applies one change: idempotent, a change that is no longer SCHEDULED gives null. Rows
   * whose target is gone or cannot take the price are skipped with the reason; "before"
   * becomes the price actually stored. The audit entry joins the transaction.
   */
  async apply(
    tx: Prisma.TransactionClient,
    changeId: string,
    now: Date,
    actor: AuditActor,
  ): Promise<PriceChangeApplyResult | null> {
    const claimed = await tx.priceChange.updateMany({
      where: { id: changeId, status: PriceChangeStatus.SCHEDULED },
      data: { status: PriceChangeStatus.APPLIED, appliedAt: now },
    });
    if (claimed.count === 0) return null;
    const change = await tx.priceChange.findUniqueOrThrow({
      where: { id: changeId },
      include: { items: true },
    });
    const states = await this.store.loadStates(tx, change.items);
    const writes: PriceChangeWrite[] = [];
    const marks: PriceChangeItemMark[] = [];
    for (const item of change.items) {
      const state = states.get(item.id)!;
      const decision = applyDecision(state);
      marks.push({
        itemId: item.id,
        before: state.current,
        skip: decision.skip,
        rolledBack: false,
      });
      if (decision.write)
        writes.push({
          itemId: item.id,
          price:
            item.afterPrice === null
              ? null
              : MoneyUtils.toMinor(item.afterPrice),
        });
    }
    await this.store.writePrices(
      tx,
      new Map(change.items.map((item) => [item.id, item])),
      writes,
    );
    await this.store.markApplied(tx, marks);
    const applySkippedCount = marks.length - writes.length;
    await tx.priceChange.update({
      where: { id: changeId },
      data: { applySkippedCount },
    });
    const audit = PRICE_CHANGE_AUDIT[change.catalog];
    await this.publisher.publish(tx, PriceChangeApplied, {
      locationId: change.locationId,
      actor,
      subject: { type: audit.entity, id: changeId },
      data: { changeId, catalog: change.catalog },
      audit: {
        entityType: audit.entity,
        entityId: changeId,
        eventType: audit.applied,
        actionType: AuditActionType.ACTION,
        payload: {
          title: change.title,
          appliedCount: writes.length,
          applySkippedCount,
        },
      },
    });
    return {
      changeId,
      locationId: change.locationId,
      catalog: change.catalog,
      title: change.title,
      appliedCount: writes.length,
      applySkippedCount,
    };
  }

  /**
   * Applies the SCHEDULED changes of the location whose date has come (location today or
   * earlier), of both catalogs, oldest first. The applied ones are kept for `takeDueApplied`.
   */
  async applyDue(
    tx: Prisma.TransactionClient,
    locationId: string,
    now: Date,
  ): Promise<void> {
    const { timezone } = await this.locations.getLocale(locationId, tx);
    const today = TimeUtils.zonedDateStr(now, timezone);
    const due = await tx.priceChange.findMany({
      where: {
        locationId,
        status: PriceChangeStatus.SCHEDULED,
        effectiveDate: { lte: TimeUtils.dateOnly(today) },
      },
      orderBy: [{ effectiveDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    for (const { id } of due) {
      const applied = await this.apply(tx, id, now, PRICE_CHANGE_SYSTEM_ACTOR);
      if (applied)
        this.dueByTx.set(tx, [...(this.dueByTx.get(tx) ?? []), applied]);
    }
  }

  /** The changes `applyDue` applied in this transaction; call after commit and announce them. */
  takeDueApplied(tx: Prisma.TransactionClient): PriceChangeApplyResult[] {
    const applied = this.dueByTx.get(tx) ?? [];
    this.dueByTx.delete(tx);
    return applied;
  }

  /** After commit: drops the price caches of the change that came into force. */
  async announce(applied: PriceChangeApplyResult): Promise<void> {
    await Promise.all([
      this.cache.invalidate(CacheDependency.pricing(applied.locationId)),
      this.cache.invalidate(
        priceChangeCatalogCache(applied.catalog, applied.locationId),
      ),
    ]);
  }
}
