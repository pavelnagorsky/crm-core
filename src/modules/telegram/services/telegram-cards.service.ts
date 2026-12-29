import { Injectable, NotFoundException } from '@nestjs/common';
import {
  Prisma,
  TelegramCard,
  TelegramCardStatus,
  TelegramLink,
} from '@prisma/client';
import { subDays, subMinutes } from 'date-fns';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../../../database/database.service.js';
import {
  CARD_RETENTION_DAYS,
  OPENED_FOR_MINUTES,
} from '../constants/telegram.constants.js';
import {
  CLIENT_CARD_KINDS,
  OPENED_CARD_KINDS,
} from '../constants/opened-card-kinds.js';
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

  /** One card with no other work in its transaction. */
  async sendOne(draft: TelegramCardDraft): Promise<void> {
    await this.db.$transaction((tx) => this.create([draft], tx));
  }

  /**
   * Shows what the person opened in the message they pressed. Every opening is a new card and the previous one of the
   * message is closed: its late press must not touch another booking. A message with a card sent to the person keeps it,
   * then the screen comes as a new message, as without `messageId`.
   */
  open(draft: TelegramCardDraft, messageId: number | null): Promise<void> {
    return this.db.$transaction((tx) => this.openIn(draft, messageId, tx));
  }

  /** The bot shows a screen of its own in the message of the opened card. */
  async closeOwn(cardId: string, userId: string): Promise<void> {
    const card = await this.findOwnAny(cardId, userId);
    if (!card || !isOpenedKind(card))
      throw new NotFoundException('Card not found');
    await this.db.telegramCard.updateMany({
      where: { id: card.id },
      data: { status: TelegramCardStatus.CLOSED },
    });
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

  /**
   * The person's own card; null for someone else's, one older than 14 days and an opened one whose message shows
   * something else by now: a late press of its button must not touch the booking.
   */
  async findOwn(cardId: string, userId: string): Promise<TelegramCard | null> {
    const card = await this.findOwnAny(cardId, userId);
    const isLeft =
      card && isOpenedKind(card) && card.status === TelegramCardStatus.CLOSED;
    return isLeft ? null : card;
  }

  private async findOwnAny(
    cardId: string,
    userId: string,
  ): Promise<TelegramCard | null> {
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

  /** The booking or the client on the last screen of the person; null: another screen, or it was long ago. */
  async opened(userId: string, now = new Date()): Promise<TelegramCard | null> {
    const link = await this.links.findByUser(userId);
    return link?.openedCardId &&
      link.screenOpenedAt &&
      link.screenOpenedAt >= subMinutes(now, OPENED_FOR_MINUTES)
      ? this.findOwn(link.openedCardId, userId)
      : null;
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

  /** Links with a client in the chat, those that do not work any more too. */
  linksWithClients(): Promise<TelegramLink[]> {
    return this.db.telegramLink.findMany({
      where: { cards: { some: clientsLive() } },
    });
  }

  /** Draws the cards with clients again. */
  async refreshClients(linkId: string, accessHash: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const cards = await tx.telegramCard.findMany({
        where: { linkId, ...clientsLive() },
        select: { id: true, sendAt: true },
      });
      await this.queue.send(cards.map(jobOf), tx);
      await tx.telegramLink.updateMany({
        where: { id: linkId },
        data: { accessHash },
      });
    });
  }

  /** Older messages are not updated any more. */
  async deleteOld(now = new Date()): Promise<number> {
    const { count } = await this.db.telegramCard.deleteMany({
      where: { createdAt: { lt: retainedSince(now) } },
    });
    return count;
  }

  private async openIn(
    draft: TelegramCardDraft,
    messageId: number | null,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const id = randomUUID();
    // The link is held until commit: two presses in one message go one after another.
    const { count } = await tx.telegramLink.updateMany({
      where: { id: draft.linkId },
      data: {
        screenOpenedAt: draft.sendAt,
        awaitedText: null,
        askedText: null,
        openedCardId: id,
        openedDay: null,
        // The access may change and come back between two sweeps: the next one draws the card anew.
        accessHash: null,
      },
    });
    // Disconnected meanwhile.
    if (!count) return;
    const place = messageId !== null && {
      linkId: draft.linkId,
      messageId,
      status: { not: TelegramCardStatus.CLOSED },
    };
    const isTaken =
      place &&
      (await tx.telegramCard.count({
        where: { ...place, kind: { notIn: OPENED_CARD_KINDS } },
      })) > 0;
    if (!place || isTaken) {
      await this.create([{ ...draft, id }], tx);
      return;
    }
    await tx.telegramCard.updateMany({
      where: place,
      data: { status: TelegramCardStatus.CLOSED },
    });
    const card = await tx.telegramCard.create({
      data: { ...draft, id, messageId },
      select: { id: true, sendAt: true },
    });
    await this.queue.send([jobOf(card)], tx);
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

const isOpenedKind = ({ kind }: TelegramCard) =>
  OPENED_CARD_KINDS.includes(kind);

const clientsLive = () => ({
  kind: { in: CLIENT_CARD_KINDS },
  status: { not: TelegramCardStatus.CLOSED },
  createdAt: { gte: retainedSince() },
});

const retainedSince = (now = new Date()) => subDays(now, CARD_RETENTION_DAYS);

function jobOf(card: Pick<TelegramCard, 'id' | 'sendAt'>) {
  return { data: { cardId: card.id }, startAfter: card.sendAt };
}

function compareKeys(a: string | null, b: string | null): number {
  const left = a ?? '';
  const right = b ?? '';
  return left < right ? -1 : left > right ? 1 : 0;
}
