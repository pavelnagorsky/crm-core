import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { GroupSession, GroupSessionStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { withTransactionRetry } from '../../../../shared/database/transactions/transaction-retry.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { ClientsService } from '../../../clients/services/clients.service.js';
import { GroupSeriesFacade } from '../../../group-sessions/group-series.facade.js';
import { LocationService } from '../../../location/services/location.service.js';
import { bookingWithItemsInclude } from '../../constants/booking-with-items.include.js';
import { EnrollInSeriesDto } from '../../dto/enroll-in-series.dto.js';
import { BulkBookingResult } from '../../interfaces/bulk-booking-result.interface.js';
import { SeriesEnrollment } from '../../interfaces/series-enrollment.interface.js';
import { ACTIVE_BOOKING_STATUSES } from '../../rules/booking-cron.rules.js';
import { bulkSkipReason } from '../../rules/bulk-booking-skip.rules.js';
import { isSessionParticipant } from '../../rules/group-participant.rules.js';
import { BookingSelectionService } from '../booking-selection.service.js';
import { BookingReadService } from '../read/booking-read.service.js';
import { BookingLifecycleService } from './booking-lifecycle.service.js';
import { GroupSeatsService } from './group-seats.service.js';
import { MemberBookingsService } from './member-bookings.service.js';

type Tx = Prisma.TransactionClient;

/**
 * «На все следующие занятия» and «Выписать из группы» (docs/companies-groups-tech.md, 6.3): the
 * membership in its own transaction, then a transaction per booking. Broken off in the middle,
 * the same request goes on from where it stopped.
 */
@Injectable()
export class GroupSeriesEnrollmentService {
  private readonly logger = new Logger(GroupSeriesEnrollmentService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly locations: LocationService,
    private readonly clients: ClientsService,
    private readonly selection: BookingSelectionService,
    private readonly seats: GroupSeatsService,
    private readonly series: GroupSeriesFacade,
    private readonly bookings: MemberBookingsService,
    private readonly read: BookingReadService,
    private readonly lifecycle: BookingLifecycleService,
  ) {}

  /** `session` and the later sessions of its series get a booking of the client each. */
  async enroll(
    session: GroupSession,
    dto: EnrollInSeriesDto,
    actor: AuditActor,
    ownStaffId?: string,
  ): Promise<SeriesEnrollment> {
    const { locationId, seriesId } = session;
    if (!seriesId) throw new AppException(ErrorCode.GROUP_SERIES_RULE_INVALID);
    if (session.status !== GroupSessionStatus.SCHEDULED)
      throw new AppException(
        ErrorCode.GROUP_SESSION_CLOSED,
        HttpStatus.CONFLICT,
      );
    const partySize = dto.partySize ?? 1;
    const allowOverbook = dto.allowOverbook === true;
    const notifyClient = dto.notifyClient ?? true;
    // The service and the seats of one booking: refused before anything is written.
    await this.selection.resolveForBooking(
      locationId,
      { groupSessionId: session.id, partySize },
      true,
    );
    const { timezone, brandId } =
      await this.locations.getBookingSettings(locationId);
    const member = await withTransactionRetry('group-series-join', () =>
      this.db.$transaction(async (tx) => {
        await this.locations.lockActive(tx, locationId);
        const clientId = await this.clientId(tx, brandId, dto);
        // The session on the screen is full: asked before the client joins. Without a lock, so a
        // seat taken right after it ends up in `skipped`, as in any other session.
        if (!(await this.seats.hasClient(tx, session.id, clientId)))
          await this.seats.assertRoom(tx, session, {
            seats: partySize,
            held: 0,
            allowOverbook,
          });
        return this.series.join(tx, {
          seriesId,
          clientId,
          partySize,
          fromDate: TimeUtils.zonedDateStr(session.startAt, timezone),
          createdByUserId: actor.id ?? null,
        });
      }),
    );
    const result = await this.bookings.book(
      member,
      await this.series.sessionsFrom(session, new Date()),
      { actor, allowOverbook, notifyClient, ownStaffId },
    );
    if (result.booked.length > 0)
      await this.series.publishEnrolled(
        locationId,
        member,
        result.booked[0].startAt,
        notifyClient,
        actor,
      );
    this.logger.log(
      `series member enrolled: memberId=${member.id} seriesId=${seriesId} booked=${result.booked.length} skipped=${result.skipped.length}`,
    );
    return result;
  }

  /** Takes the client of a participant off the group and cancels their coming bookings from here on. */
  async leave(
    session: GroupSession,
    bookingId: string,
    actor: AuditActor,
  ): Promise<BulkBookingResult> {
    const { locationId, seriesId } = session;
    const booking = await this.read.findByIdInLocation(locationId, bookingId);
    if (!isSessionParticipant(booking) || booking.groupSessionId !== session.id)
      throw new AppException(
        ErrorCode.BOOKING_NOT_IN_GROUP_SESSION,
        HttpStatus.CONFLICT,
      );
    const { clientId } = booking;
    if (!seriesId || !clientId)
      throw new AppException(
        ErrorCode.GROUP_SERIES_MEMBER_LEFT,
        HttpStatus.CONFLICT,
      );
    await this.series.leave(
      locationId,
      seriesId,
      clientId,
      session.startAt,
      actor,
    );
    const now = new Date();
    const sessionIds = await this.series.sessionIds(
      seriesId,
      session.startAt > now ? { gte: session.startAt } : { gt: now },
    );
    const coming = await this.db.booking.findMany({
      where: {
        locationId,
        clientId,
        deletedAt: null,
        status: { in: [...ACTIVE_BOOKING_STATUSES] },
        groupSessionId: { in: sessionIds },
      },
      include: bookingWithItemsInclude,
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    });
    const result: BulkBookingResult = { done: [], skipped: [] };
    for (const item of coming)
      try {
        await this.lifecycle.cancelForLeft(item, actor);
        result.done.push(item.id);
      } catch (error) {
        result.skipped.push({ id: item.id, reason: bulkSkipReason(error) });
      }
    return result;
  }

  private async clientId(
    tx: Tx,
    brandId: string,
    dto: EnrollInSeriesDto,
  ): Promise<string> {
    if (dto.clientId) {
      const picked = await this.clients.findForBooking(
        brandId,
        dto.clientId,
        tx,
      );
      if (!picked)
        throw new AppException(
          ErrorCode.BOOKING_CLIENT_NOT_FOUND,
          HttpStatus.NOT_FOUND,
        );
      return picked.id;
    }
    const firstName = dto.firstName?.trim();
    const phone = dto.phone?.trim();
    if (!firstName || !phone)
      throw new AppException(
        ErrorCode.BOOKING_CLIENT_CONTACTS_REQUIRED,
        HttpStatus.BAD_REQUEST,
      );
    const client = await this.clients.resolveForBooking(
      brandId,
      phone,
      firstName,
      dto.lastName?.trim() || '',
      dto.email ?? undefined,
      tx,
    );
    return client.id;
  }
}
