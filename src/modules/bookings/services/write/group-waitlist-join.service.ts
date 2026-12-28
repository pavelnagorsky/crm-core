import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { BookingVisibility, LocationFeature } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AdvisoryLock } from '../../../../shared/database/transactions/advisory-lock.js';
import { withTransactionRetry } from '../../../../shared/database/transactions/transaction-retry.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { ClassifiedTraffic } from '../../../booking-traffic/interfaces/classified-traffic.interface.js';
import { ClientsService } from '../../../clients/services/clients.service.js';
import { GroupWaitlistFacade } from '../../../group-sessions/group-waitlist.facade.js';
import { LocationService } from '../../../location/services/location.service.js';
import { BookingCommands } from '../../booking-commands.js';
import { BookingChannel } from '../../enums/booking-channel.enum.js';
import { JoinWaitlistDto } from '../../dto/join-waitlist.dto.js';
import { PublicBookingRequestContext } from '../../interfaces/public-booking-request-context.interface.js';
import { ResolvedBookingChannel } from '../../interfaces/resolved-booking-channel.interface.js';
import { WaitlistJoined } from '../../interfaces/waitlist-joined.interface.js';
import { isSelfBookingBlocked } from '../../rules/client-ban.rules.js';
import { assertSeatsAllowed } from '../../rules/group-participant.rules.js';
import { BookingAbonementService } from '../booking-abonement.service.js';
import { BookingPhoneGuardService } from '../booking-phone-guard.service.js';
import { PublicBookingRateLimiter } from '../public-booking-rate-limiter.js';
import { SessionSeatsReader } from '../read/session-seats.service.js';
import { GroupSeatsService } from './group-seats.service.js';

/**
 * A guest joins the waitlist of a full session (docs/companies-groups-tech.md, 6.6). Every check
 * runs under the lock of the session, so nobody joins the line at the moment a seat frees up:
 * either the seat is seen and offered, or the guest is in line and the enrollment sees them.
 */
@Injectable()
export class GroupWaitlistJoinService {
  private readonly logger = new Logger(GroupWaitlistJoinService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly commands: BookingCommands,
    private readonly rateLimiter: PublicBookingRateLimiter,
    private readonly locations: LocationService,
    private readonly seats: GroupSeatsService,
    private readonly seatsReader: SessionSeatsReader,
    private readonly waitlists: GroupWaitlistFacade,
    private readonly phoneGuard: BookingPhoneGuardService,
    private readonly abonements: BookingAbonementService,
    private readonly clients: ClientsService,
  ) {}

  async join(
    locationId: string,
    sessionId: string,
    dto: JoinWaitlistDto,
    attribution: ResolvedBookingChannel,
    traffic: ClassifiedTraffic,
    context: PublicBookingRequestContext,
  ): Promise<WaitlistJoined> {
    const settings = await this.locations.getBookingSettings(locationId);
    if (settings.bookingVisibility === BookingVisibility.PRIVATE)
      throw new AppException(
        ErrorCode.BOOKING_NOT_AVAILABLE,
        HttpStatus.FORBIDDEN,
      );
    if (!settings.features.includes(LocationFeature.GROUPS))
      throw this.notFound();
    await this.commands.assertOnlineBookingOpen(locationId);
    await this.rateLimiter.assertAllowed(dto.phone, context.ip);
    const idempotencyKey = dto.idempotencyKey.toLowerCase();
    const replay = await this.waitlists.findByKey(locationId, idempotencyKey);
    if (replay) return this.joined(replay, sessionId);

    const phone = dto.phone.trim();
    const known = await this.clients.findByPhoneForBooking(
      settings.brandId,
      phone,
    );
    if (isSelfBookingBlocked(attribution.channel, known?.bannedAt ?? null))
      throw new AppException(ErrorCode.CLIENT_BANNED, HttpStatus.FORBIDDEN);
    const byAbonement = await this.abonements.phoneTokenMatches(
      context.phoneToken,
      phone,
      settings.brandId,
    );

    const entry = await withTransactionRetry('waitlist.join', () =>
      this.db.$transaction(async (tx) => {
        // 1. The request key, then the location and the session (step 3a).
        await AdvisoryLock.xact(
          tx,
          'waitlist-join',
          locationId,
          idempotencyKey,
        );
        const again = await this.waitlists.findByKey(
          locationId,
          idempotencyKey,
          tx,
        );
        if (again) return again;
        await this.locations.lockActive(tx, locationId);
        const session = await this.seats.lock(tx, sessionId);
        if (session.locationId !== locationId) throw this.notFound();
        await this.seats.assertOpen(session, true, tx);
        if (
          !this.waitlists.isOpen(
            session,
            settings.waitlistCutoffMinutes,
            new Date(),
          )
        )
          throw new AppException(
            ErrorCode.WAITLIST_CLOSED,
            HttpStatus.CONFLICT,
          );
        const service = await tx.service.findUniqueOrThrow({
          where: { id: session.serviceId },
          select: { seatsPerBooking: true },
        });
        try {
          assertSeatsAllowed(dto.seats, service.seatsPerBooking, false);
        } catch {
          throw new AppException(
            ErrorCode.WAITLIST_SEATS_TOO_MANY,
            HttpStatus.BAD_REQUEST,
          );
        }
        const seats = (await this.seatsReader.read([session], tx)).get(
          session.id,
        )!;
        if (seats.seatsLeft > 0)
          throw new AppException(
            ErrorCode.GROUP_SESSION_HAS_SEATS,
            HttpStatus.CONFLICT,
            { seatsLeft: seats.seatsLeft },
          );
        const booked =
          known !== null &&
          (await this.seats.hasClient(tx, session.id, known.id));
        if (booked || (await this.waitlists.hasPhone(tx, session.id, phone)))
          throw new AppException(
            ErrorCode.WAITLIST_ALREADY_JOINED,
            HttpStatus.CONFLICT,
          );
        const admission = await this.phoneGuard.admit(
          tx,
          locationId,
          phone,
          dto.phoneVerificationId,
          context.ip,
        );
        return this.waitlists.add(tx, {
          sessionId: session.id,
          locationId,
          firstName: dto.firstName.trim(),
          lastName: dto.lastName?.trim() ?? '',
          phone,
          email: dto.email?.trim() || null,
          seats: dto.seats,
          phoneUnverified: admission.unverified,
          requestIp: admission.requestIp,
          byAbonement,
          channel: attribution.channel as BookingChannel,
          bookingPageId: attribution.bookingPageId,
          bookingWidgetId: attribution.bookingWidgetId,
          trafficSource: traffic.source,
          trafficSourceDetail: traffic.detail,
          idempotencyKey,
        });
      }),
    );
    this.logger.log(
      `waitlist joined: entryId=${entry.id} sessionId=${entry.sessionId} seats=${entry.seats} unverified=${entry.phoneUnverified}`,
    );
    return this.joined(entry, sessionId);
  }

  private async joined(
    entry: WaitlistJoined['entry'],
    sessionId: string,
  ): Promise<WaitlistJoined> {
    // The key was used for another session.
    if (entry.sessionId !== sessionId)
      throw new AppException(
        ErrorCode.BOOKING_IDEMPOTENCY_CONFLICT,
        HttpStatus.CONFLICT,
      );
    return { entry, position: await this.waitlists.position(entry) };
  }

  private notFound(): AppException {
    return new AppException(
      ErrorCode.GROUP_SESSION_NOT_FOUND,
      HttpStatus.NOT_FOUND,
    );
  }
}
