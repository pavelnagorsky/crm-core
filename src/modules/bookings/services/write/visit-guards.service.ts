import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Client, GroupSession, Prisma } from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { CalendarFacade } from '../../../calendar/calendar.facade.js';
import { partySizeOf } from '../../../calendar/rules/booking-lines.js';
import { hasStaffOverlap } from '../../../calendar/rules/has-staff-overlap.js';
import { StaffDayLock } from '../../../calendar/services/availability/staff-day-lock.service.js';
import { ClientsService } from '../../../clients/services/clients.service.js';
import { GroupSeriesFacade } from '../../../group-sessions/group-series.facade.js';
import { PricingFacade } from '../../../pricing/pricing.facade.js';
import { BookingClientDraft } from '../../interfaces/booking-client-draft.interface.js';
import { BookingSlot } from '../../interfaces/booking-slot.interface.js';
import { HeldVisitTeam } from '../../interfaces/held-visit-team.interface.js';
import { PreparedBookingCreate } from '../../interfaces/prepared-booking-create.interface.js';
import { ResolvedBookingClient } from '../../interfaces/resolved-booking-client.interface.js';
import { isSelfBookingBlocked } from '../../rules/client-ban.rules.js';
import { bookingClient } from '../../rules/resolved-booking-client.rules.js';
import { BookingSchedulingService } from '../booking-scheduling.service.js';
import { GroupSeatsService } from './group-seats.service.js';

/**
 * The checks of a new visit inside its transaction, in the lock order of CLAUDE.md, after the
 * location (shared, LocationService.lockActive): the limited promotions, the abonement
 * accounts, the staff-day slots and the client. Each one re-reads under its lock what the
 * preparation read without one.
 */
@Injectable()
export class VisitGuards {
  private readonly logger = new Logger(VisitGuards.name);

  constructor(
    private readonly pricing: PricingFacade,
    private readonly staffDays: StaffDayLock,
    private readonly calendar: CalendarFacade,
    private readonly scheduling: BookingSchedulingService,
    private readonly clients: ClientsService,
    private readonly seats: GroupSeatsService,
    private readonly series: GroupSeriesFacade,
  ) {}

  /**
   * Promotions, abonements and slots of the team, in lock order. The limited promotions of the
   * location are locked as a whole first, so a team picked again later re-checks its limits
   * without a new lock. When the slot of an "any staff" item was taken meanwhile, the rule
   * picks again among the staff free now (their days are locked with the first pick); 409
   * BOOKING_SLOT_UNAVAILABLE only when nobody is free or a named staff member is taken.
   */
  async holdTeam(
    tx: Prisma.TransactionClient,
    prepared: PreparedBookingCreate,
  ): Promise<HeldVisitTeam> {
    const { locationId, timezone, scheduled } = prepared;
    await this.pricing.lockLimits(tx, locationId);
    await prepared.holdLimits(tx, scheduled.items);
    const items =
      (await prepared.holdAbonements(tx, scheduled)) ?? scheduled.items;
    if (prepared.session)
      return {
        scheduled,
        items,
        session: await this.holdSeats(tx, prepared, prepared.session),
      };
    await this.staffDays.lock(
      tx,
      this.slotsToLock(items, scheduled.anyStaff),
      timezone,
    );
    // Custom time books over the schedule, as a manual interval does on update; one staff
    // member still cannot do two services of this booking at once.
    if (prepared.isCustomTime) {
      if (hasStaffOverlap(items))
        throw new AppException(
          ErrorCode.BOOKING_STAFF_ASSIGNMENT_OVERLAP,
          HttpStatus.BAD_REQUEST,
        );
      return { scheduled, items, session: null };
    }
    if (hasStaffOverlap(items)) this.slotTaken(locationId, items[0]);
    const taken = await this.calendar.findUnavailableSlot(
      locationId,
      items,
      timezone,
      tx,
    );
    if (!taken) return { scheduled, items, session: null };
    if (scheduled.anyStaff[items.indexOf(taken)] === null)
      this.slotTaken(locationId, taken);
    const again = await this.scheduling.scheduleUnderLock(
      prepared.scheduleRequest,
      tx,
    );
    if (!again || hasStaffOverlap(again.items))
      this.slotTaken(locationId, taken);
    this.logger.log(
      `any staff picked again: locationId=${locationId} taken=${taken.staffId} staff=${again.items.map((item) => item.staffId).join(',')}`,
    );
    prepared.checkTeam(again);
    await prepared.holdLimits(tx, again.items);
    return {
      scheduled: again,
      items: (await prepared.holdAbonements(tx, again)) ?? again.items,
      session: null,
    };
  }

  /**
   * Seats in a group session (docs/companies-groups-tech.md, 6.2): the session holds the time of
   * its staff member, so no slot is locked or checked, only the session and its seats.
   */
  private async holdSeats(
    tx: Prisma.TransactionClient,
    prepared: PreparedBookingCreate,
    expected: GroupSession,
  ): Promise<GroupSession> {
    const session = await this.seats.lockPrepared(tx, expected);
    const { waitlist } = prepared;
    await this.seats.assertOpen(session, !prepared.internal && !waitlist, tx);
    if (waitlist) await this.seats.holdWaitlistTurn(tx, session, waitlist);
    await this.seats.assertRoom(tx, session, {
      seats: partySizeOf(prepared.scheduled.items),
      held: 0,
      allowOverbook: prepared.allowOverbook,
      fromWaitlist: waitlist !== null,
    });
    if (prepared.seriesMemberId)
      await this.series.holdMember(tx, prepared.seriesMemberId);
    return session;
  }

  /** What the session would refuse in the transaction, read without its lock: for a draft. */
  async checkSeats(
    db: Prisma.TransactionClient,
    { session, client, scheduled, allowOverbook }: PreparedBookingCreate,
  ): Promise<void> {
    if (!session) return;
    await this.seats.assertClientFree(db, session.id, client.known.id);
    await this.seats.assertRoom(db, session, {
      seats: partySizeOf(scheduled.items),
      held: 0,
      allowOverbook,
      fromWaitlist: false,
    });
  }

  /** A guest of the waitlist leaves it with the booking just written. */
  async leaveWaitlist(
    tx: Prisma.TransactionClient,
    { waitlist }: PreparedBookingCreate,
    bookingId: string,
  ): Promise<void> {
    if (waitlist) await this.seats.leaveWaitlist(tx, waitlist, bookingId);
  }

  /** 409 BOOKING_GROUP_CLIENT_EXISTS: the client already has a booking in the session. */
  async assertNewToSession(
    tx: Prisma.TransactionClient,
    { session }: PreparedBookingCreate,
    clientId: string | null,
  ): Promise<void> {
    if (session) await this.seats.assertClientFree(tx, session.id, clientId);
  }

  /**
   * The client of the booking, in its transaction (B18): one found by phone is read again and a
   * new phone gets its client here, so a failed booking leaves no client behind. A guest banned
   * meanwhile is refused. An email typed for a picked client without one is saved.
   */
  async resolveClient(
    tx: Prisma.TransactionClient,
    prepared: PreparedBookingCreate,
  ): Promise<ResolvedBookingClient> {
    const { client } = prepared;
    const resolved = client.byPhone
      ? bookingClient(
          await this.clientByPhone(tx, prepared.brandId, client.byPhone),
        )
      : client.known;
    if (isSelfBookingBlocked(prepared.attribution.channel, resolved.bannedAt))
      throw new AppException(ErrorCode.CLIENT_BANNED, HttpStatus.FORBIDDEN);
    const emailToFill = prepared.clientEmailToFill;
    if (!emailToFill || !resolved.id || !client.picked) return resolved;
    const email = await this.clients.fillMissingEmail(
      resolved.id,
      emailToFill,
      tx,
    );
    // A picked client exists only on manual bookings, which have an actor.
    if (email === emailToFill && prepared.actor)
      await this.clients.publishEmailFilled(
        tx,
        prepared.brandId,
        client.picked,
        email,
        prepared.actor,
      );
    return { ...resolved, email };
  }

  /**
   * The client of a phone typed for a booking, found or created in the booking transaction: the
   * one way a new or edited booking links a client by phone, so a failed write leaves none.
   */
  clientByPhone(
    tx: Prisma.TransactionClient,
    brandId: string,
    byPhone: NonNullable<BookingClientDraft['byPhone']>,
  ): Promise<Client> {
    return this.clients.resolveForBooking(
      brandId,
      byPhone.phone,
      byPhone.firstName,
      byPhone.lastName,
      byPhone.email ?? undefined,
      tx,
    );
  }

  /** The items, and every candidate of an "any staff" item at the item time. */
  private slotsToLock(
    items: readonly BookingSlot[],
    anyStaff: readonly (string[] | null)[],
  ): BookingSlot[] {
    return [
      ...items,
      ...items.flatMap((item, index) =>
        (anyStaff[index] ?? []).map((staffId) => ({ ...item, staffId })),
      ),
    ];
  }

  private slotTaken(locationId: string, taken: BookingSlot): never {
    this.logger.warn(
      `slot unavailable: locationId=${locationId} staffId=${taken.staffId} startAt=${taken.startAt.toISOString()}`,
    );
    throw new AppException(
      ErrorCode.BOOKING_SLOT_UNAVAILABLE,
      HttpStatus.CONFLICT,
    );
  }
}
