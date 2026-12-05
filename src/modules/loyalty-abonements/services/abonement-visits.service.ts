import { Injectable, Logger } from '@nestjs/common';
import {
  BookingStatus,
  LoyaltyAccountStatus,
  LoyaltyEntryKind,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { certificateToday } from '../../loyalty/rules/certificate-validity.rules.js';
import { AbonementLedgerService } from '../../loyalty/services/abonement-ledger.service.js';
import { LOYALTY_CABINET_TRANSACTION } from '../../loyalty-cabinet/constants/loyalty-cabinet.constants.js';
import { accountPublication } from '../../loyalty-cabinet/rules/account-publication.rules.js';
import { LoyaltyAccountEventsService } from '../../loyalty-cabinet/services/loyalty-account-events.service.js';
import {
  AbonementStarted,
  AbonementVisitWrittenOff,
} from '../events/abonement.events.js';
import { AbonementBookingState } from '../interfaces/abonement-booking-state.interface.js';
import { AbonementSyncItem } from '../interfaces/abonement-sync-item.interface.js';
import { planVisitSync } from '../rules/abonement-visit-sync.rules.js';
import { AbonementTermService } from './abonement-term.service.js';

type Tx = Prisma.TransactionClient;

/** Rounds of «lock, read again» before giving up on a booking whose abonements keep changing. */
const LOCK_ROUNDS = 3;

/**
 * Writes visits off abonements by the state of a booking (docs/loyalty-stage3-api.md, section 6).
 * The journal is brought to what the booking needs now, under the locks of its abonements: a
 * repeated or late event changes nothing and the order of events does not matter. Reads the
 * abonement columns of booking items and the no-show decision (AbonementNoShow), which belong to
 * this domain; the booking status and items stay the bookings module's.
 */
@Injectable()
export class AbonementVisitsService {
  private readonly logger = new Logger(AbonementVisitsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly loyalty: LoyaltyFacade,
    private readonly abonements: AbonementLedgerService,
    private readonly brands: BrandService,
    private readonly events: LoyaltyAccountEventsService,
    private readonly term: AbonementTermService,
  ) {}

  /**
   * VISIT for each item on an abonement of a COMPLETED booking (or a NO_SHOW whose decision
   * writes off) that has none; VISIT_REVERSAL for each net VISIT no longer needed. The no-show
   * decision is taken at the first sync of the no-show by the brand setting then, and dropped
   * when the booking leaves NO_SHOW. A visit that comes back to an abonement past its term burns
   * at once; free visits of such an abonement burn too.
   */
  async syncBookingVisits(
    bookingId: string,
    actor: AuditActor,
    now = new Date(),
  ): Promise<void> {
    const first = await this.readState(this.db, bookingId);
    if (!first?.accountIds.length) return;
    await this.db.$transaction(async (tx) => {
      const state = await this.lockAndRead(tx, bookingId, first.accountIds);
      if (!state) return;
      await this.decideNoShow(tx, state);
      const plan = planVisitSync(state, state.items, state.lines);
      const items = new Map(state.items.map((item) => [item.id, item]));
      for (const { bookingItemId, accountId } of plan.reverse)
        await this.reverse(tx, state, accountId, bookingItemId, items, actor, now);
      for (const item of plan.record) await this.record(tx, state, item, actor);
      for (const accountId of state.accountIds) {
        const account = await this.loyalty.findAccount(accountId, tx);
        if (account) await this.term.expireIfDue(tx, account, now);
      }
    }, LOYALTY_CABINET_TRANSACTION);
  }

  /**
   * Locks the abonements of the booking (id order) and reads it again under the locks. A booking
   * edited meanwhile onto another abonement gets that one locked too.
   */
  private async lockAndRead(
    tx: Tx,
    bookingId: string,
    accountIds: readonly string[],
  ): Promise<AbonementBookingState | null> {
    const locked = new Set<string>();
    let wanted = [...accountIds];
    for (let round = 0; round < LOCK_ROUNDS; round++) {
      await this.loyalty.lockAbonementAccounts(tx, wanted);
      wanted.forEach((id) => locked.add(id));
      const state = await this.readState(tx, bookingId);
      if (!state) return null;
      wanted = state.accountIds.filter((id) => !locked.has(id));
      if (!wanted.length) return state;
    }
    throw new Error(
      `abonements of booking ${bookingId} keep changing: no stable state to sync`,
    );
  }

  /** The booking (deleted ones too), its items and the VISIT lines of its items; null when gone. */
  private async readState(
    db: Tx,
    bookingId: string,
  ): Promise<AbonementBookingState | null> {
    const booking = await db.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true,
        locationId: true,
        status: true,
        deletedAt: true,
        location: { select: { brandId: true } },
        items: {
          select: {
            id: true,
            locationId: true,
            startAt: true,
            abonementAccountId: true,
            abonementCounterId: true,
            abonementVisitPrice: true,
            abonementNoShow: { select: { writesOff: true } },
          },
          orderBy: [{ sortOrder: 'asc' }, { startAt: 'asc' }, { id: 'asc' }],
        },
      },
    });
    if (!booking) return null;
    const lines = await db.loyaltyEntry.findMany({
      where: {
        kind: { in: [LoyaltyEntryKind.VISIT, LoyaltyEntryKind.VISIT_REVERSAL] },
        OR: [
          { bookingId },
          { bookingItemId: { in: booking.items.map((item) => item.id) } },
        ],
      },
      select: {
        bookingItemId: true,
        accountId: true,
        kind: true,
        counterId: true,
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const items: AbonementSyncItem[] = booking.items.map((item) => ({
      id: item.id,
      accountId: item.abonementAccountId,
      counterId: item.abonementCounterId,
      visitPrice: item.abonementVisitPrice,
      locationId: item.locationId,
      startAt: item.startAt,
      noShowWritesOff: item.abonementNoShow?.writesOff ?? null,
    }));
    const tracked = lines.flatMap((line) =>
      line.bookingItemId ? [{ ...line, bookingItemId: line.bookingItemId }] : [],
    );
    const accountIds = [
      ...new Set([
        ...items.flatMap((item) => (item.accountId ? [item.accountId] : [])),
        ...tracked.map((line) => line.accountId),
      ]),
    ].sort();
    return {
      id: booking.id,
      brandId: booking.location.brandId,
      locationId: booking.locationId,
      status: booking.status,
      deleted: booking.deletedAt !== null,
      items,
      lines: tracked,
      accountIds,
    };
  }

  /**
   * The no-show decision of the items on abonements: taken once, by the brand setting at the
   * first sync of the no-show; removed when the booking is no longer a no-show.
   */
  private async decideNoShow(tx: Tx, state: AbonementBookingState): Promise<void> {
    const onAbonement = state.items.filter((item) => item.counterId);
    if (state.status === BookingStatus.NO_SHOW) {
      if (state.deleted) return;
      const undecided = onAbonement.filter((item) => item.noShowWritesOff === null);
      if (!undecided.length) return;
      const writesOff = await this.brands.abonementNoShowWritesOff(state.brandId, tx);
      await tx.abonementNoShow.createMany({
        data: undecided.map((item) => ({ bookingItemId: item.id, writesOff })),
        skipDuplicates: true,
      });
      const decided = await tx.abonementNoShow.findMany({
        where: { bookingItemId: { in: undecided.map((item) => item.id) } },
        select: { bookingItemId: true, writesOff: true },
      });
      for (const row of decided) {
        const item = state.items.find((candidate) => candidate.id === row.bookingItemId);
        if (item) item.noShowWritesOff = row.writesOff;
      }
      return;
    }
    const decided = state.items.filter((item) => item.noShowWritesOff !== null);
    if (!decided.length) return;
    await tx.abonementNoShow.deleteMany({
      where: { bookingItemId: { in: decided.map((item) => item.id) } },
    });
    for (const item of decided) item.noShowWritesOff = null;
  }

  /** VISIT_REVERSAL of one net VISIT of the item on this abonement, with its event. */
  private async reverse(
    tx: Tx,
    state: AbonementBookingState,
    accountId: string,
    bookingItemId: string,
    items: ReadonlyMap<string, AbonementSyncItem>,
    actor: AuditActor,
    now: Date,
  ): Promise<void> {
    const visit = [...state.lines]
      .reverse()
      .find(
        (line) =>
          line.bookingItemId === bookingItemId &&
          line.accountId === accountId &&
          line.kind === LoyaltyEntryKind.VISIT,
      );
    const change = await this.abonements.reverseVisit(tx, {
      accountId,
      bookingId: state.id,
      bookingItemId,
      locationId: items.get(bookingItemId)?.locationId ?? state.locationId,
      occurredAt: now,
      actor,
    });
    if (!change.changed || !visit?.counterId) return;
    // The next round of the same item sees this reversal.
    state.lines.push({
      bookingItemId,
      accountId,
      kind: LoyaltyEntryKind.VISIT_REVERSAL,
      counterId: visit.counterId,
    });
    await this.publishVisit(tx, change.account, visit.counterId, 1, state.id, actor);
  }

  /**
   * VISIT of an item. An abonement that cannot take it (closed, or the counter has no visits:
   * written off by hand or voided meanwhile) is left as it is: the visit is not repeated and the
   * event is not retried for nothing.
   */
  private async record(
    tx: Tx,
    state: AbonementBookingState,
    item: AbonementSyncItem,
    actor: AuditActor,
  ): Promise<void> {
    const accountId = item.accountId!;
    const counterId = item.counterId!;
    const account = await this.loyalty.findAccount(accountId, tx);
    const counter = await tx.abonementCounter.findFirst({
      where: { id: counterId, accountId },
      select: { balance: true },
    });
    if (
      !account ||
      account.status !== LoyaltyAccountStatus.ACTIVE ||
      !counter ||
      counter.balance < 1
    ) {
      this.logger.warn(
        `abonement visit skipped: bookingId=${state.id} itemId=${item.id} accountId=${accountId} status=${account?.status ?? 'missing'} balance=${counter?.balance ?? 'missing'}`,
      );
      return;
    }
    const result = await this.abonements.recordVisit(tx, {
      accountId,
      counterId,
      visitPrice: item.visitPrice ?? new Prisma.Decimal(0),
      bookingId: state.id,
      bookingItemId: item.id,
      locationId: item.locationId,
      occurredAt: item.startAt,
      actor,
    });
    state.lines.push({
      bookingItemId: item.id,
      accountId,
      kind: LoyaltyEntryKind.VISIT,
      counterId,
    });
    if (result.started && result.account.validUntil)
      await this.events.publish(
        tx,
        result.account,
        actor,
        accountPublication(
          AbonementStarted,
          {
            accountId,
            validFrom: certificateToday(item.startAt, account.timezone),
            validUntil: TimeUtils.dateOnlyStr(result.account.validUntil),
            reason: 'FIRST_VISIT',
          },
          null,
        ),
      );
    await this.publishVisit(tx, result.account, counterId, -1, state.id, actor);
  }

  /** `loyalty.abonement-visit-written-off` with the counter balance after the line. No audit entry. */
  private async publishVisit(
    tx: Tx,
    account: LoyaltyAccountWithLocations,
    counterId: string,
    visits: number,
    bookingId: string,
    actor: AuditActor,
  ): Promise<void> {
    const counter = await tx.abonementCounter.findUniqueOrThrow({
      where: { id: counterId },
      select: { balance: true },
    });
    await this.events.publish(
      tx,
      account,
      actor,
      accountPublication(
        AbonementVisitWrittenOff,
        { accountId: account.id, counterId, visits, balance: counter.balance, bookingId },
        null,
      ),
    );
  }
}
