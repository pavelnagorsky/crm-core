import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { BookingChannel } from '@prisma/client';
import { subMonths } from 'date-fns';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { DatabaseService } from '../../../database/database.service.js';
import { TRAFFIC_STAT_RETENTION_MONTHS } from '../constants/traffic-limits.constants.js';
import { TrafficSource } from '../enums/traffic-source.enum.js';
import { ClassifiedTraffic } from '../interfaces/classified-traffic.interface.js';
import { PageHourStat } from '../interfaces/page-hour-stat.interface.js';
import { TrafficTouch } from '../interfaces/traffic-touch.interface.js';
import { classifyTraffic } from '../rules/traffic-classify.rules.js';
import { normalizeReferrerHost } from '../rules/traffic-sanitize.rules.js';
import { BookingChannelEvent } from '../../booking-channels/enums/booking-channel-event.enum.js';
import { TrafficChannelEvent } from '../interfaces/traffic-channel-event.interface.js';
import { TrafficSourceViews } from '../interfaces/traffic-source-views.interface.js';

const HOUR_MS = 60 * 60 * 1000;

function hourStartOf(moment: Date): Date {
  return new Date(Math.floor(moment.getTime() / HOUR_MS) * HOUR_MS);
}

/**
 * Classifies online visits by marketing source and owns BookingTrafficStat: hourly views, form
 * opens and funnel steps (a service picked, a time picked) of booking pages and widgets per source.
 */
@Injectable()
export class BookingTrafficService {
  private readonly logger = new Logger(BookingTrafficService.name);
  private readonly ownHosts: string[];

  constructor(
    private readonly db: DatabaseService,
    config: ConfigService,
  ) {
    const domain = config.get<IFrontendConfig>('frontend')?.domain;
    const host = normalizeReferrerHost(domain);
    // A visit from our own pages (the booking page itself, the CRM) is not a source.
    this.ownHosts = host ? [host] : [];
  }

  classify(touch: TrafficTouch | null | undefined): ClassifiedTraffic {
    return classifyTraffic(touch, this.ownHosts);
  }

  /** Adds one event to the source's counter of the current UTC hour. */
  async recordChannelEvent(
    event: TrafficChannelEvent,
    now = new Date(),
  ): Promise<void> {
    const hourStart = hourStartOf(now);
    const one = (kind: BookingChannelEvent) => (event.event === kind ? 1 : 0);
    await this.db.$executeRaw`
      INSERT INTO "BookingTrafficStat"
        ("locationId", "hourStart", "channel", "channelId", "source",
         "views", "formOpens", "serviceSelects", "slotSelects")
      VALUES (
        ${event.locationId},
        ${hourStart}::timestamptz AT TIME ZONE 'UTC',
        ${event.channel}::"BookingChannel",
        ${event.channelId},
        ${event.source}::"TrafficSource",
        ${one(BookingChannelEvent.VIEW)},
        ${one(BookingChannelEvent.FORM_OPEN)},
        ${one(BookingChannelEvent.SERVICE_SELECT)},
        ${one(BookingChannelEvent.SLOT_SELECT)}
      )
      ON CONFLICT ("locationId", "hourStart", "channelId", "source") DO UPDATE
      SET "views" = "BookingTrafficStat"."views" + EXCLUDED."views",
          "formOpens" = "BookingTrafficStat"."formOpens" + EXCLUDED."formOpens",
          "serviceSelects" = "BookingTrafficStat"."serviceSelects" + EXCLUDED."serviceSelects",
          "slotSelects" = "BookingTrafficStat"."slotSelects" + EXCLUDED."slotSelects"
    `;
  }

  /** Sets the counters of booking pages in past hours: a repeat gives the same numbers. */
  async setPageStats(stats: readonly PageHourStat[]): Promise<void> {
    await this.db.$transaction(
      stats.map(({ locationId, bookingPageId, hour, source, ...counts }) => {
        const counters = {
          views: counts.views,
          serviceSelects: counts.serviceSelects,
          slotSelects: counts.slotSelects,
          formOpens: counts.formOpens,
        };
        const key = {
          locationId,
          hourStart: hourStartOf(hour),
          channelId: bookingPageId,
          source,
        };
        return this.db.bookingTrafficStat.upsert({
          where: { locationId_hourStart_channelId_source: key },
          create: { ...key, channel: BookingChannel.PUBLIC_PAGE, ...counters },
          update: counters,
        });
      }),
    );
  }

  /** Views, form opens and funnel steps per source of the location's pages and widgets, hours in [from, to). */
  async trafficBySource(
    locationId: string,
    from: Date,
    to: Date,
  ): Promise<TrafficSourceViews[]> {
    const rows = await this.db.bookingTrafficStat.groupBy({
      by: ['source'],
      where: { locationId, hourStart: { gte: from, lt: to } },
      _sum: { views: true, formOpens: true, serviceSelects: true, slotSelects: true },
    });
    return rows.map((row) => ({
      source: row.source as TrafficSource,
      views: row._sum.views ?? 0,
      formOpens: row._sum.formOpens ?? 0,
      serviceSelects: row._sum.serviceSelects ?? 0,
      slotSelects: row._sum.slotSelects ?? 0,
    }));
  }

  /**
   * The first hour the location's pages counted a funnel step: the steps are counted from their
   * release (A15). Null before any; the stats are kept for the retention period only.
   */
  async funnelStepsSince(locationId: string): Promise<Date | null> {
    const first = await this.db.bookingTrafficStat.aggregate({
      where: {
        locationId,
        OR: [{ serviceSelects: { gt: 0 } }, { slotSelects: { gt: 0 } }],
      },
      _min: { hourStart: true },
    });
    return first._min?.hourStart ?? null;
  }

  /** Monthly: drops hourly counters older than the retention period. */
  @ExclusiveCron('0 40 4 1 * *')
  async purgeExpiredStats(now = new Date()): Promise<number> {
    const { count } = await this.db.bookingTrafficStat.deleteMany({
      where: {
        hourStart: { lt: subMonths(now, TRAFFIC_STAT_RETENTION_MONTHS) },
      },
    });
    if (count > 0)
      this.logger.log(`Deleted ${count} booking traffic stat row(s)`);
    return count;
  }
}
