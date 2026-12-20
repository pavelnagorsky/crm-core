import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BookingsFacade } from '../../bookings/bookings.facade.js';
import { DomainEventsFacade } from '../../domain-events/domain-events.facade.js';
import { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { GroupSessionsFacade } from '../../group-sessions/group-sessions.facade.js';
import { LocationService } from '../../location/services/location.service.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { OrdersFacade } from '../../orders/orders.facade.js';
import { PAYROLL_EARNINGS_QUEUE } from '../../payroll/constants/payroll-sync.constants.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { PayrollSyncFailureKind } from '../enums/payroll-sync-failure-kind.enum.js';
import { PayrollFailedSource } from '../interfaces/payroll-failed-source.interface.js';
import { PayrollSyncFailure } from '../interfaces/payroll-sync-failure.interface.js';

/**
 * Visits, sales and group sessions whose commissions the payroll subscriber gave up on (their events wait in its
 * dead-letter queue for the automatic replay), for the period page: «Не удалось посчитать
 * начисления по 2 визитам: 12 мая (Анна), 14 мая (Ольга)». Several events of one visit are one item.
 */
@Injectable()
export class PayrollSyncFailuresService {
  constructor(
    private readonly db: DatabaseService,
    private readonly events: DomainEventsFacade,
    private readonly bookings: BookingsFacade,
    private readonly orders: OrdersFacade,
    private readonly loyalty: LoyaltyFacade,
    private readonly locations: LocationService,
    private readonly staff: StaffService,
    private readonly groupSessions: GroupSessionsFacade,
  ) {}

  async list(locationId: string): Promise<PayrollSyncFailure[]> {
    const failed = await this.events.failed(PAYROLL_EARNINGS_QUEUE, locationId);
    if (!failed.length) return [];
    const locale = (await this.locations.getLocalesByIds([locationId])).get(
      locationId,
    );
    if (!locale) return [];
    const sources = new Map<string, PayrollFailedSource>();
    await this.db.$transaction(async (tx) => {
      for (const event of failed) {
        const source = await this.describe(tx, event, locale.timezone);
        const key = `${source.kind}:${source.sourceId}`;
        const known = sources.get(key);
        if (!known) sources.set(key, source);
        else for (const id of source.staffIds) known.staffIds.add(id);
      }
    });
    const names = await this.staff.namesByIds([
      ...new Set(
        [...sources.values()].flatMap((source) => [...source.staffIds]),
      ),
    ]);
    return [...sources.values()]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((source) => ({
        kind: source.kind,
        sourceId: source.sourceId,
        date: source.date,
        staffNames: [...source.staffIds]
          .map((id) => names.get(id))
          .filter((name): name is string => !!name),
      }));
  }

  private async describe(
    tx: Prisma.TransactionClient,
    event: DomainEventMessage,
    timezone: string,
  ): Promise<PayrollFailedSource> {
    const data = (event.data ?? {}) as Record<string, unknown>;
    if (typeof data.bookingId === 'string')
      return this.visit(tx, data.bookingId, event, timezone);
    if (typeof data.sessionId === 'string')
      return this.groupSession(tx, data.sessionId, event, timezone);
    if (typeof data.orderId === 'string')
      return this.order(tx, data.orderId, event, timezone);
    if (typeof data.accountId === 'string') {
      const account = await this.loyalty.findAccount(data.accountId, tx);
      if (account) return this.order(tx, account.orderId, event, timezone);
    }
    return this.unknown(event, PayrollSyncFailureKind.SALE, timezone);
  }

  private async visit(
    tx: Prisma.TransactionClient,
    bookingId: string,
    event: DomainEventMessage,
    timezone: string,
  ): Promise<PayrollFailedSource> {
    const booking = await this.bookings.findIncludingDeleted(tx, bookingId);
    if (!booking)
      return {
        ...this.unknown(event, PayrollSyncFailureKind.VISIT, timezone),
        sourceId: bookingId,
      };
    return {
      kind: PayrollSyncFailureKind.VISIT,
      sourceId: bookingId,
      date: TimeUtils.zonedDateStr(booking.startAt, timezone),
      staffIds: new Set(booking.items.map((item) => item.staffId)),
    };
  }

  private async groupSession(
    tx: Prisma.TransactionClient,
    sessionId: string,
    event: DomainEventMessage,
    timezone: string,
  ): Promise<PayrollFailedSource> {
    const session = await this.groupSessions.findForPayroll(tx, sessionId);
    if (!session)
      return {
        ...this.unknown(event, PayrollSyncFailureKind.GROUP_SESSION, timezone),
        sourceId: sessionId,
      };
    return {
      kind: PayrollSyncFailureKind.GROUP_SESSION,
      sourceId: sessionId,
      date: TimeUtils.zonedDateStr(session.startAt, timezone),
      staffIds: new Set([session.staffId]),
    };
  }

  private async order(
    tx: Prisma.TransactionClient,
    orderId: string,
    event: DomainEventMessage,
    timezone: string,
  ): Promise<PayrollFailedSource> {
    const order = await this.orders.soldLines(tx, { orderId });
    if (!order)
      return {
        ...this.unknown(event, PayrollSyncFailureKind.SALE, timezone),
        sourceId: orderId,
      };
    if (order.bookingId)
      return this.visit(tx, order.bookingId, event, timezone);
    const soldAt = order.lines
      .map((line) => line.occurredAt)
      .sort((a, b) => a.getTime() - b.getTime())[0];
    return {
      kind: PayrollSyncFailureKind.SALE,
      sourceId: orderId,
      date: TimeUtils.zonedDateStr(
        soldAt ?? new Date(event.occurredAt),
        timezone,
      ),
      staffIds: new Set(
        order.lines
          .map((line) => line.sellerStaffId)
          .filter((id): id is string => !!id),
      ),
    };
  }

  /** The source is gone: the day of the event stands for it. */
  private unknown(
    event: DomainEventMessage,
    kind: PayrollSyncFailureKind,
    timezone: string,
  ): PayrollFailedSource {
    return {
      kind,
      sourceId: event.id,
      date: TimeUtils.zonedDateStr(new Date(event.occurredAt), timezone),
      staffIds: new Set(),
    };
  }
}
