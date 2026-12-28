import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { BookingStatus } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { AUTOMATIC_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { BookingRequestsUnanswered } from '../events/booking.events.js';
import { UnansweredRequestCandidate } from '../interfaces/unanswered-request-candidate.interface.js';
import {
  REQUESTS_UNANSWERED_LOOKBACK_MS,
  requestsUnansweredWindow,
  unansweredRequestsOfDay,
} from '../rules/booking-requests-unanswered.rules.js';

/**
 * At 22:00 of each location: requests of the day still PENDING when their time has passed, one
 * `BookingRequestsUnanswered` per location. Nothing cancels or completes a request by itself, so
 * staff must call the client. Hourly at minute 0: the location is in its 22:00 hour in exactly
 * one run a day, and `@ExclusiveCron` keeps that run to one process, so the day is announced once
 * without state. A missed run (the app was down) skips that day.
 */
@Injectable()
export class BookingRequestsUnansweredCron {
  private readonly logger = new Logger(BookingRequestsUnansweredCron.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  @ExclusiveCron(CronExpression.EVERY_HOUR)
  async announce(now = new Date()): Promise<number> {
    const candidates: UnansweredRequestCandidate[] =
      await this.db.booking.findMany({
        where: {
          status: BookingStatus.PENDING,
          startAt: {
            gt: new Date(now.getTime() - REQUESTS_UNANSWERED_LOOKBACK_MS),
            lte: now,
          },
          deletedAt: null,
          location: AUTOMATIC_LOCATION_WHERE,
        },
        select: {
          id: true,
          locationId: true,
          startAt: true,
          clientFirstName: true,
          clientLastName: true,
          items: { select: { staff: { select: { userId: true } } } },
          location: { select: { timezone: true } },
        },
      });

    const byLocation = new Map<string, UnansweredRequestCandidate[]>();
    for (const request of candidates)
      byLocation.set(request.locationId, [
        ...(byLocation.get(request.locationId) ?? []),
        request,
      ]);

    let published = 0;
    for (const [locationId, requests] of byLocation) {
      const window = requestsUnansweredWindow(
        now,
        requests[0].location.timezone,
      );
      if (!window) continue;
      const unanswered = unansweredRequestsOfDay(requests, window);
      if (!unanswered.length) continue;
      try {
        await this.db.$transaction((tx) =>
          this.publisher.publish(tx, BookingRequestsUnanswered, {
            locationId,
            actor: SYSTEM_ACTOR,
            data: { day: window.day, requests: unanswered },
          }),
        );
        published++;
      } catch (error) {
        this.logger.error(
          `Unanswered requests event failed: locationId=${locationId}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    if (published)
      this.logger.log(
        `Unanswered requests events published: count=${published}`,
      );
    return published;
  }
}
