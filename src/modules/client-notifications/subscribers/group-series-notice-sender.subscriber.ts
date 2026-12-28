import { Injectable, Logger } from '@nestjs/common';
import { SmsMessageKind } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import type { DomainEventData } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventInbox } from '../../domain-events/services/domain-event-inbox.service.js';
import {
  GroupSeriesChanged,
  GroupSeriesEnded,
  GroupSeriesEnrolled,
  GroupSeriesLeft,
} from '../../group-sessions/events/group-session.events.js';
import { CLIENT_SERIES_NOTICES_QUEUE } from '../constants/client-notification-events.constants.js';
import { SmsSeriesKind } from '../interfaces/sms-series-kind.interface.js';
import { SeriesNoticeReader } from '../services/series-notice-reader.service.js';
import { SeriesNoticeService } from '../services/series-notice.service.js';

type Message<E> = DomainEventMessage<DomainEventData<E>>;

/**
 * One message to a client about a whole series of group sessions, instead of one about every
 * booking (docs/companies-groups-tech.md, 8.3): `BookingNoticeScheduler` keeps those silent. The
 * message tells the series as it is now, so two quick edits never tell the older one last.
 */
@Injectable()
@DomainEventSubscriber(CLIENT_SERIES_NOTICES_QUEUE, { skipsHistory: true })
export class GroupSeriesNoticeSender {
  private readonly logger = new Logger(GroupSeriesNoticeSender.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly inbox: DomainEventInbox,
    private readonly reader: SeriesNoticeReader,
    private readonly notices: SeriesNoticeService,
  ) {}

  /** Told once for a membership, however many times the enrollment was finished. */
  @OnDomainEvent(GroupSeriesEnrolled)
  async onEnrolled(event: Message<typeof GroupSeriesEnrolled>): Promise<void> {
    const { memberId, clientId, notifyClient } = event.data;
    if (!notifyClient) return;
    await this.tell(
      SmsMessageKind.SERIES_ENROLLED,
      memberId,
      [clientId],
      event,
    );
  }

  @OnDomainEvent(GroupSeriesLeft)
  async onLeft(event: Message<typeof GroupSeriesLeft>): Promise<void> {
    await this.tell(
      SmsMessageKind.SERIES_LEFT,
      event.id,
      [event.data.clientId],
      event,
    );
  }

  @OnDomainEvent(GroupSeriesChanged)
  async onChanged(event: Message<typeof GroupSeriesChanged>): Promise<void> {
    const { seriesId, clientIds } = event.data;
    const now = new Date();
    const wanting: string[] = [];
    for (const clientId of clientIds)
      if (await this.reader.wantsNotices(seriesId, clientId, now))
        wanting.push(clientId);
    await this.tell(SmsMessageKind.SERIES_CHANGED, event.id, wanting, event);
  }

  /** A cancellation is told to everybody, as that of a booking. */
  @OnDomainEvent(GroupSeriesEnded)
  async onEnded(event: Message<typeof GroupSeriesEnded>): Promise<void> {
    await this.tell(
      SmsMessageKind.SERIES_ENDED,
      event.id,
      event.data.clientIds,
      event,
      event.data.reason,
    );
  }

  /**
   * A transaction per client with the mark that they were told: a client that fails does not hold
   * the others, and the retry of the queue reaches only those left. The jobs of the messages deliver them: a series may
   * have dozens of clients.
   */
  private async tell(
    kind: SmsSeriesKind,
    cause: string,
    clientIds: readonly string[],
    event: DomainEventMessage<{ seriesId: string; fromStartAt: string }>,
    reason: string | null = null,
  ): Promise<void> {
    if (clientIds.length === 0) return;
    const series = await this.reader.series(event.data.seriesId);
    if (!series) return;
    const notice = {
      ...series,
      kind,
      fromStartAt: new Date(event.data.fromStartAt),
      reason,
    };
    const failures: unknown[] = [];
    for (const clientId of clientIds)
      try {
        const client = await this.reader.client(clientId);
        if (!client) continue;
        await this.db.$transaction(async (tx) => {
          const consumer = `${CLIENT_SERIES_NOTICES_QUEUE}:${clientId}`;
          if (await this.inbox.claim(tx, { id: cause }, consumer))
            await this.notices.queue(tx, notice, client, cause);
        });
      } catch (error) {
        this.logger.error(
          `series notice not queued: kind=${kind} seriesId=${event.data.seriesId} clientId=${clientId}`,
          error instanceof Error ? error.stack : String(error),
        );
        failures.push(error);
      }
    if (failures.length > 0)
      throw new AggregateError(
        failures,
        `Series ${event.data.seriesId}: ${failures.length} clients are not told`,
      );
  }
}
