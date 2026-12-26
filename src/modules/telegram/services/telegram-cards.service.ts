import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, TelegramCard, TelegramCardStatus } from '@prisma/client';
import { subDays } from 'date-fns';
import { DatabaseService } from '../../../database/database.service.js';
import { CARD_RETENTION_DAYS } from '../constants/telegram.constants.js';
import { TelegramCardKind } from '../enums/telegram-card-kind.enum.js';
import { TelegramCardBuilder } from '../interfaces/telegram-card-builder.interface.js';
import { TelegramCardDraft } from '../interfaces/telegram-card-draft.interface.js';
import { TelegramRecipient } from '../interfaces/telegram-recipient.interface.js';
import { TelegramCardBuilders } from './telegram-card-builders.service.js';
import { TelegramCardQueueService } from './telegram-card-queue.service.js';
import { TelegramLinksService } from './telegram-links.service.js';
import { TelegramOutboxClient } from './telegram-outbox.client.js';
import { TelegramSettings } from './telegram-settings.service.js';

/** What the owners of card kinds use (docs/telegram-bot-api.md, «Inside crm-core»). */
@Injectable()
export class TelegramCardsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly settings: TelegramSettings,
    private readonly builders: TelegramCardBuilders,
    private readonly links: TelegramLinksService,
    private readonly queue: TelegramCardQueueService,
    private readonly outbox: TelegramOutboxClient,
  ) {}

  /** Once per kind, in onModuleInit of the owner. */
  registerBuilder(kind: TelegramCardKind, builder: TelegramCardBuilder): void {
    this.builders.register(kind, builder);
  }

  /** People with a live link, by user id; empty while the feature is off. */
  async liveLinks(userIds: string[]): Promise<Map<string, TelegramRecipient>> {
    if (!this.settings.enabled) return new Map();
    const links = await this.links.findByUsers(userIds);
    return new Map(
      links.map(({ id, userId }) => [userId, { linkId: id, userId }]),
    );
  }

  /**
   * Rows and jobs in the transaction of the owner. Returns how many cards are new: a repeated `dedupeKey` and a link
   * disconnected meanwhile are skipped.
   */
  async create(
    drafts: TelegramCardDraft[],
    tx: Prisma.TransactionClient,
  ): Promise<number> {
    if (!this.settings.enabled || !drafts.length) return 0;
    // Holds the links until commit: a foreign key error would lose the whole transaction of the owner.
    const linkIds = [...new Set(drafts.map((draft) => draft.linkId))];
    const kept = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "TelegramLink" WHERE "id" IN (${Prisma.join(linkIds)})
      ORDER BY "id" FOR KEY SHARE`;
    const linked = new Set(kept.map((link) => link.id));
    const data = drafts
      .filter((draft) => linked.has(draft.linkId))
      // One order for all writers: two of them with the same keys wait for each other only one way.
      .sort((a, b) => compareKeys(a.dedupeKey, b.dedupeKey));
    if (!data.length) return 0;
    const cards = await tx.telegramCard.createManyAndReturn({
      data,
      skipDuplicates: true,
      select: { id: true, sendAt: true },
    });
    await this.queue.send(cards.map(jobOf), tx);
    return cards.length;
  }

  /**
   * Jobs for the cards of the booking. A card not sent yet gets one too: it may be on its way with the old state right
   * now, and otherwise the extra job finds nothing to change.
   */
  refreshBooking(
    bookingId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    return this.refresh({ bookingId }, tx);
  }

  /** The same for cards about anything else, by `sourceId`. */
  refreshSource(
    kind: TelegramCardKind,
    sourceId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    return this.refresh({ kind, sourceId }, tx);
  }

  /** Shows for a while what is being done; nothing to a person without Telegram. */
  async showDraft(
    userId: string,
    draftId: number,
    text: string,
  ): Promise<void> {
    if (!this.settings.enabled) return;
    const link = await this.links.findByUser(userId);
    if (link)
      await this.outbox.sendDraft({
        chatId: Number(link.chatId),
        draftId,
        text,
      });
  }

  /** The person's own card; null for someone else's or one older than 14 days. */
  async findOwn(cardId: string, userId: string): Promise<TelegramCard | null> {
    if (!this.settings.enabled) return null;
    const found = await this.db.telegramCard.findFirst({
      where: {
        id: cardId,
        createdAt: { gte: retainedSince() },
        link: { userId },
      },
      include: { link: true },
    });
    if (!found) return null;
    const { link, ...card } = found;
    return (await this.links.isLive(link)) ? card : null;
  }

  /** The card a message of the bot shows; null: the message is not a card. */
  findByMessage(
    linkId: string,
    messageId: number,
  ): Promise<TelegramCard | null> {
    return this.db.telegramCard.findFirst({
      where: { linkId, messageId },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** The bot showed a step of its own in the message: draw the card again whatever its hash. */
  async refreshOwn(cardId: string, userId: string): Promise<void> {
    const card = await this.findOwn(cardId, userId);
    if (!card) throw new NotFoundException('Card not found');
    await this.queue.send([{ data: { cardId: card.id, force: true } }]);
  }

  /** Older messages are not updated any more. */
  async deleteOld(now = new Date()): Promise<number> {
    const { count } = await this.db.telegramCard.deleteMany({
      where: { createdAt: { lt: retainedSince(now) } },
    });
    return count;
  }

  private async refresh(
    about:
      Pick<TelegramCard, 'bookingId'> | Pick<TelegramCard, 'kind' | 'sourceId'>,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    if (!this.settings.enabled) return;
    const cards = await tx.telegramCard.findMany({
      where: {
        ...about,
        status: { not: TelegramCardStatus.CLOSED },
        createdAt: { gte: retainedSince() },
      },
      select: { id: true, sendAt: true },
    });
    await this.queue.send(cards.map(jobOf), tx);
  }
}

const retainedSince = (now = new Date()) => subDays(now, CARD_RETENTION_DAYS);

function jobOf(card: Pick<TelegramCard, 'id' | 'sendAt'>) {
  return { data: { cardId: card.id }, startAfter: card.sendAt };
}

function compareKeys(a: string | null, b: string | null): number {
  const left = a ?? '';
  const right = b ?? '';
  return left < right ? -1 : left > right ? 1 : 0;
}
