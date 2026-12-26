import { Injectable } from '@nestjs/common';
import { ClientBotMessage, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { GroupSeriesFacade } from '../../group-sessions/group-series.facade.js';
import { SeriesNotice } from '../interfaces/series-notice.interface.js';
import { SeriesNoticeClient } from '../interfaces/series-notice-client.interface.js';
import { SmsSeriesKind } from '../interfaces/sms-series-kind.interface.js';
import { SERIES_MESSAGE_KINDS } from '../telegram/constants/series-message-kinds.constants.js';
import { SeriesMessagePayload } from '../telegram/interfaces/series-message-payload.interface.js';

const SMS_KINDS = new Map<string, SmsSeriesKind>(
  Object.entries(SERIES_MESSAGE_KINDS).map(([sms, kind]) => [
    kind,
    sms as SmsSeriesKind,
  ]),
);

/**
 * Read-only view of a group series and its clients for the messages about it, as `SmsBookingReader`
 * for bookings: bookings stand above this module. The series and its sessions come from
 * `GroupSeriesFacade`.
 */
@Injectable()
export class SeriesNoticeReader {
  constructor(
    private readonly db: DatabaseService,
    private readonly groupSeries: GroupSeriesFacade,
  ) {}

  /** The series as it is now; null for an unknown one or one of a deleted location. */
  async series(
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Omit<SeriesNotice, 'kind' | 'fromStartAt' | 'reason'> | null> {
    const row = await this.groupSeries.findForNotice(id, tx);
    if (!row) return null;
    return {
      seriesId: id,
      locationId: row.locationId,
      serviceTitle: row.serviceTitle,
      staffName: row.staffName,
      weekdays: row.weekdays,
      time: TimeUtils.minutesToHHmm(row.startMinute),
      endsOn: row.endsOn ? TimeUtils.dateOnlyStr(row.endsOn) : null,
    };
  }

  /** What a message of the bot tells, the series as it is now; null: not about a series, or the series is gone. */
  async ofMessage(
    { kind, payload }: Pick<ClientBotMessage, 'kind' | 'payload'>,
    tx?: Prisma.TransactionClient,
  ): Promise<(SeriesNotice & { clientId: string }) | null> {
    const smsKind = SMS_KINDS.get(kind);
    if (!smsKind) return null;
    const { seriesId, clientId, fromStartAt, reason } =
      payload as unknown as SeriesMessagePayload;
    const series = await this.series(seriesId, tx);
    return (
      series && {
        ...series,
        kind: smsKind,
        clientId,
        fromStartAt: new Date(fromStartAt),
        reason,
      }
    );
  }

  client(
    id: string,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<SeriesNoticeClient | null> {
    return tx.client.findUnique({
      where: { id },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        phone: true,
        email: true,
      },
    });
  }

  /** Some booking of the client in the series ahead was made with «Уведомить клиента». */
  async wantsNotices(
    seriesId: string,
    clientId: string,
    now: Date,
  ): Promise<boolean> {
    const sessionIds = await this.groupSeries.sessionIds(seriesId, { gt: now });
    if (sessionIds.length === 0) return false;
    const booking = await this.db.booking.findFirst({
      where: {
        clientId,
        deletedAt: null,
        notifyClient: true,
        startAt: { gt: now },
        groupSessionId: { in: sessionIds },
      },
      select: { id: true },
    });
    return booking !== null;
  }
}
