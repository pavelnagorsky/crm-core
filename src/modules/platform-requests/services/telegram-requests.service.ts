import { Injectable } from '@nestjs/common';
import {
  PlatformRequestChannel,
  PlatformRequestEventKind,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { withTransactionRetry } from '../../../shared/database/transactions/transaction-retry.js';
import { TelegramLinksService } from '../../telegram/services/telegram-links.service.js';
import { RequestAuthor } from '../interfaces/request-author.interface.js';
import { TelegramRequestEvent } from '../interfaces/telegram-request-event.interface.js';
import { stateFromEvents } from '../rules/request-state.js';
import { RequestPersonService } from './request-person.service.js';

/**
 * Talks with the support bot. The bot tells what happened, the state is counted from all the events: they may come
 * twice and in any order after the first message. A talk that was deleted here comes back only when the client writes.
 */
@Injectable()
export class TelegramRequestsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly links: TelegramLinksService,
    private readonly people: RequestPersonService,
  ) {}

  async receive(event: TelegramRequestEvent): Promise<void> {
    const telegramUserId = BigInt(event.telegramUserId);
    const author = await this.author(telegramUserId);
    const at = new Date(event.at);
    const key = {
      telegramTopicId: event.topicId,
      telegramCase: event.case,
    };
    await withTransactionRetry('platform-request.telegram', () =>
      this.db.$transaction(async (tx) => {
        await AdvisoryLock.xact(tx, 'platform-request-topic', event.topicId);
        const known = await tx.platformRequest.count({ where: key });
        if (!known && event.kind !== PlatformRequestEventKind.CLIENT_WROTE)
          return;
        const { id: requestId } = await tx.platformRequest.upsert({
          where: { telegramTopicId_telegramCase: key },
          create: {
            ...key,
            ...author,
            channel: PlatformRequestChannel.TELEGRAM,
            telegramUserId,
            telegramTopicUrl: event.topicUrl,
            name: event.name,
            createdAt: at,
          },
          update: {
            telegramTopicUrl: event.topicUrl,
            name: event.name ?? undefined,
          },
          select: { id: true },
        });
        await tx.platformRequestEvent.createMany({
          data: [{ requestId, kind: event.kind, at, eventKey: event.eventKey }],
          skipDuplicates: true,
        });
        const events = await tx.platformRequestEvent.findMany({
          where: { requestId },
          orderBy: [{ at: 'asc' }, { id: 'asc' }],
        });
        await tx.platformRequest.update({
          where: { id: requestId },
          data: { ...stateFromEvents(events), createdAt: events[0].at },
        });
      }),
    );
  }

  /** The same Telegram may be connected to an account of the CRM. */
  private async author(telegramUserId: bigint): Promise<RequestAuthor> {
    const link = await this.links.findByTelegram(telegramUserId);
    return link
      ? this.people.byUser(link.userId)
      : { userId: null, brandId: null };
  }
}
