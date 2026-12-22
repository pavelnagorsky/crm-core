import { HttpStatus, Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { PrismaErrorCode } from '../../../shared/database/errors/prisma-error-codes.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ErrorCodeEntry } from '../../../shared/interfaces/error-code-entry.interface.js';
import { BookingsAggregatesService } from '../../bookings/aggregates/services/bookings-aggregates.service.js';
import { BookingChannel } from '../../bookings/enums/booking-channel.enum.js';
import { BookingTrafficService } from '../../booking-traffic/services/booking-traffic.service.js';
import { TrafficTouch } from '../../booking-traffic/interfaces/traffic-touch.interface.js';
import { BookingChannelEvent } from '../enums/booking-channel-event.enum.js';
import { BookingPageScope } from '../enums/booking-page-scope.enum.js';
import { BookingChannelStats } from '../interfaces/booking-channel-stats.interface.js';
import { ChannelEventTarget } from '../interfaces/channel-event-target.interface.js';
import { ChannelWithLocations } from '../interfaces/channel-with-locations.interface.js';
import { channelEventTarget } from '../rules/channel-event-target.js';
import { channelLocationIds } from '../rules/channel-locations.js';
import { BookingPagesService } from './booking-pages.service.js';
import { BookingWidgetsService } from './booking-widgets.service.js';

/**
 * Totals of pages and widgets and their public events (docs/booking-network-tech.md, 2.7). Totals
 * are of the whole channel, whatever location of the cabinet reads them.
 */
@Injectable()
export class BookingChannelStatsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly bookings: BookingsAggregatesService,
    private readonly pages: BookingPagesService,
    private readonly widgets: BookingWidgetsService,
    private readonly traffic: BookingTrafficService,
  ) {}

  async forPages(ids: string[]): Promise<Map<string, BookingChannelStats>> {
    if (!ids.length) return new Map();
    const [counters, counts] = await Promise.all([
      this.db.bookingPageStats.findMany({ where: { pageId: { in: ids } } }),
      this.bookings.countCreatedByChannelLocations(ids, []),
    ]);
    const result = this.emptyStats(ids);
    for (const row of counters) Object.assign(result.get(row.pageId)!, this.totals(row));
    for (const row of counts)
      if (row.bookingPageId)
        this.addBookings(result.get(row.bookingPageId), row.locationId, row._count._all);
    return result;
  }

  async forWidgets(ids: string[]): Promise<Map<string, BookingChannelStats>> {
    if (!ids.length) return new Map();
    const [counters, counts] = await Promise.all([
      this.db.bookingWidgetStats.findMany({ where: { widgetId: { in: ids } } }),
      this.bookings.countCreatedByChannelLocations([], ids),
    ]);
    const result = this.emptyStats(ids);
    for (const row of counters) Object.assign(result.get(row.widgetId)!, this.totals(row));
    for (const row of counts)
      if (row.bookingWidgetId)
        this.addBookings(result.get(row.bookingWidgetId), row.locationId, row._count._all);
    return result;
  }

  /** Counts an event of a published page; `locationId` must be one of its locations (404 otherwise). */
  async recordPage(
    pageId: string,
    event: BookingChannelEvent,
    locationId: string | undefined,
    traffic?: TrafficTouch,
  ): Promise<void> {
    const page = await this.pages.getPublished(pageId);
    const network = page.scope === BookingPageScope.NETWORK;
    const target = this.target(page, network, event, locationId, ErrorCode.BOOKING_PAGE_NOT_FOUND);
    if (target.total) {
      const field = target.total;
      try {
        await this.db.bookingPageStats.upsert({
          where: { pageId },
          create: { pageId, [field]: 1 },
          update: { [field]: { increment: 1 } },
        });
      } catch (error: unknown) {
        this.rethrowDeletedChannel(error, ErrorCode.BOOKING_PAGE_NOT_FOUND);
      }
    }
    await this.recordTraffic(BookingChannel.PUBLIC_PAGE, pageId, target, traffic);
  }

  /** Counts an event of a published widget; `locationId` must be one of its locations (404 otherwise). */
  async recordWidget(
    widgetId: string,
    event: BookingChannelEvent,
    locationId: string | undefined,
    traffic?: TrafficTouch,
  ): Promise<void> {
    const widget = await this.widgets.getPublished(widgetId);
    const network = widget.locations.length > 1;
    const target = this.target(widget, network, event, locationId, ErrorCode.BOOKING_WIDGET_NOT_FOUND);
    if (target.total) {
      const field = target.total;
      try {
        await this.db.bookingWidgetStats.upsert({
          where: { widgetId },
          create: { widgetId, [field]: 1 },
          update: { [field]: { increment: 1 } },
        });
      } catch (error: unknown) {
        this.rethrowDeletedChannel(error, ErrorCode.BOOKING_WIDGET_NOT_FOUND);
      }
    }
    await this.recordTraffic(BookingChannel.WIDGET, widgetId, target, traffic);
  }

  private target(
    channel: ChannelWithLocations & { locationId: string },
    network: boolean,
    event: BookingChannelEvent,
    locationId: string | undefined,
    notMember: ErrorCodeEntry,
  ): ChannelEventTarget {
    // A location outside the channel: the channel is not found there.
    if (locationId !== undefined && !channelLocationIds(channel).includes(locationId))
      throw new AppException(notMember, HttpStatus.NOT_FOUND);
    return channelEventTarget({ event, locationId, network, anchorId: channel.locationId });
  }

  private async recordTraffic(
    channel: BookingChannel,
    channelId: string,
    target: ChannelEventTarget,
    traffic: TrafficTouch | undefined,
  ): Promise<void> {
    if (!target.traffic) return;
    await this.traffic.recordChannelEvent({
      locationId: target.traffic.locationId,
      channel,
      channelId,
      event: target.traffic.event,
      source: this.traffic.classify(traffic).source,
    });
  }

  private totals(row: { views: number; formOpens: number; branchSelects: number }) {
    return { views: row.views, formOpens: row.formOpens, branchSelects: row.branchSelects };
  }

  private addBookings(
    stats: BookingChannelStats | undefined,
    locationId: string,
    count: number,
  ): void {
    if (!stats) return;
    stats.bookings += count;
    stats.byLocation.push({ locationId, bookings: count });
  }

  private emptyStats(ids: string[]): Map<string, BookingChannelStats> {
    return new Map(
      ids.map((id) => [
        id,
        { views: 0, formOpens: 0, branchSelects: 0, bookings: 0, byLocation: [] },
      ]),
    );
  }

  private rethrowDeletedChannel(error: unknown, code: ErrorCodeEntry): never {
    if (
      typeof error === 'object' &&
      error &&
      'code' in error &&
      error.code === PrismaErrorCode.FOREIGN_KEY_VIOLATION
    ) {
      throw new AppException(code, HttpStatus.NOT_FOUND);
    }
    throw error;
  }
}
