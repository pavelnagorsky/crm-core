import { Injectable, Logger } from '@nestjs/common';
import {
  ClientBotAuthor,
  ClientBotMessage,
  ClientBotMessageStatus,
  Prisma,
  TrafficSource,
} from '@prisma/client';
import { subDays } from 'date-fns';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../../../database/database.service.js';
import { MESSAGE_RETENTION_DAYS } from '../constants/client-bot.constants.js';
import {
  GIVE_UP_MS,
  INLINE_GRACE_SECONDS,
} from '../constants/client-bot-queue.constants.js';
import { ClientBotEventType } from '../enums/client-bot-event-type.enum.js';
import { ClientBotMessageKind } from '../enums/client-bot-message-kind.enum.js';
import { ClientBotAnswer } from '../interfaces/client-bot-answer.interface.js';
import { ClientBotLinkTarget } from '../interfaces/client-bot-link-target.interface.js';
import { ClientBotMessageDraft } from '../interfaces/client-bot-message-draft.interface.js';
import { ClientScreen } from '../interfaces/client-screen.interface.js';
import { SAID } from '../rules/said.js';
import { choiceRows, opensPage, pagesFrom } from '../rules/client-screen.js';
import { ClientBotMessageQueue } from './client-bot-message-queue.service.js';
import { ClientBotPageCodes } from './client-bot-page-codes.service.js';
import { ClientBotSender } from './client-bot-sender.service.js';

/**
 * Messages to people of the bots. `queue` in a transaction, then `deliver` after it: the person does not wait for the
 * queue, and a crash in between is picked up by the job.
 */
@Injectable()
export class ClientBotMessages {
  private readonly logger = new Logger(ClientBotMessages.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly jobs: ClientBotMessageQueue,
    private readonly sender: ClientBotSender,
    private readonly pageCodes: ClientBotPageCodes,
  ) {}

  /** Null: a message with this `dedupeKey` exists. */
  async queue(
    draft: ClientBotMessageDraft,
    tx: Prisma.TransactionClient,
    now = new Date(),
  ): Promise<string | null> {
    const [created] = await this.queueMany([draft], tx, now);
    return created ?? null;
  }

  /** Ids of the new ones. */
  async queueMany(
    drafts: ClientBotMessageDraft[],
    tx: Prisma.TransactionClient,
    now = new Date(),
  ): Promise<string[]> {
    if (!drafts.length) return [];
    const created = await tx.clientBotMessage.createManyAndReturn({
      data: drafts.map(({ staffUserId, payload, sendAt, ...draft }) => ({
        ...draft,
        author: staffUserId ? ClientBotAuthor.STAFF : ClientBotAuthor.BOT,
        staffUserId,
        payload: payload ?? {},
        status: ClientBotMessageStatus.PENDING,
        sendAt: sendAt ?? now,
      })),
      skipDuplicates: true,
      select: { id: true, sendAt: true },
    });
    const grace = new Date(now.getTime() + INLINE_GRACE_SECONDS * 1000);
    await this.jobs.send(
      created.map(({ id, sendAt }) => ({
        messageId: id,
        startAfter: sendAt > grace ? sendAt : grace,
      })),
      tx,
    );
    return created.map(({ id }) => id);
  }

  /** One message on its own. */
  async send(draft: ClientBotMessageDraft): Promise<string | null> {
    const id = await this.db.$transaction((tx) => this.queue(draft, tx));
    if (id) await this.deliver(id);
    return id;
  }

  /** The answer to a step of a person: a new message, or the one with the pressed button changes. */
  async answer(
    chatId: string,
    answer: ClientBotAnswer,
  ): Promise<string | null> {
    const draft = await this.draftOf(chatId, answer);
    return answer.instead
      ? this.replace(answer.instead, draft)
      : this.send(draft);
  }

  /** For `queue`, when the answer goes in a transaction with something else: made before it. */
  async draftOf(
    chatId: string,
    {
      screen: plain,
      kind = ClientBotMessageKind.ANSWER,
      choices = [],
      bookingId,
      dialogId,
      instead,
    }: ClientBotAnswer,
  ): Promise<ClientBotMessageDraft> {
    const screen = opensPage(plain)
      ? pagesFrom(
          plain,
          await this.sourceOf(chatId),
          await this.pageCodes.codeFor(chatId),
        )
      : plain;
    const id = instead ?? randomUUID();
    const buttons = [...choiceRows(id, choices), ...screen.buttons];
    return {
      id,
      chatId,
      kind,
      payload: {
        screen: { ...screen, buttons } as unknown as Prisma.InputJsonObject,
        ...(choices.length && { choices: choices.map(({ value }) => value) }),
      },
      bookingId,
      dialogId,
    };
  }

  /** What the pressed `choice` stands for; null: the message of this chat has no such button any more. */
  async choiceOf(
    chatId: string,
    { id, index }: { id: string; index: number },
  ): Promise<Prisma.JsonObject | null> {
    const message = await this.db.clientBotMessage.findFirst({
      where: { id, chatId, kind: ClientBotMessageKind.ANSWER },
      select: { payload: true },
    });
    const { choices = [] } = (message?.payload ?? {}) as {
      choices?: Prisma.JsonObject[];
    };
    return choices[index] ?? null;
  }

  /** The message in the chat becomes another one. Null: there is no such message. */
  async replace(
    messageId: string,
    draft: ClientBotMessageDraft,
  ): Promise<string | null> {
    const id = await this.db.$transaction((tx) =>
      this.queueReplace(messageId, draft, tx),
    );
    if (id) await this.deliver(id);
    return id;
  }

  /** The words stay, there is nothing to press any more. `note`: what was pressed. */
  async dropButtons(messageId: string, note?: string): Promise<void> {
    const message = await this.find(messageId);
    if (!message) return;
    const { screen } = message.payload as unknown as { screen: ClientScreen };
    await this.replace(message.id, {
      chatId: message.chatId,
      kind: message.kind,
      payload: {
        screen: {
          ...screen,
          notes: note ? [note] : screen.notes,
          buttons: [],
        } as unknown as Prisma.InputJsonObject,
      },
      bookingId: message.bookingId ?? undefined,
    });
  }

  /** The same in a transaction; `deliver` goes after it. */
  async queueReplace(
    messageId: string,
    { chatId, kind, payload, bookingId }: ClientBotMessageDraft,
    tx: Prisma.TransactionClient,
  ): Promise<string | null> {
    const { count } = await tx.clientBotMessage.updateMany({
      where: {
        id: messageId,
        chatId,
        author: { not: ClientBotAuthor.CLIENT },
      },
      data: {
        kind,
        payload: payload ?? {},
        bookingId: bookingId ?? null,
        // The row itself is what is not repeated; the key may belong to another message with the same words.
        dedupeKey: null,
      },
    });
    if (!count) return null;
    await this.refresh([messageId], tx);
    return messageId;
  }

  /** Never throws: the job of the message repeats a failure. */
  async deliver(messageId: string): Promise<void> {
    try {
      await this.sender.process(messageId);
    } catch (error) {
      this.logger.warn(
        `client bot message is left to the queue: messageId=${messageId} error=${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** The facts behind messages already in the chat have changed: their words follow. */
  async refresh(
    messageIds: string[],
    tx: Prisma.TransactionClient,
    now = new Date(),
  ): Promise<void> {
    if (!messageIds.length) return;
    const later = new Date(now.getTime() + INLINE_GRACE_SECONDS * 1000);
    // On its way for the first time with the old words: it is changed when it has arrived.
    await tx.clientBotMessage.updateMany({
      where: {
        id: { in: messageIds },
        telegramMessageId: null,
        status: ClientBotMessageStatus.SENDING,
      },
      data: {
        status: ClientBotMessageStatus.PENDING,
        claimedAt: null,
        sendAt: later,
      },
    });
    await tx.clientBotMessage.updateMany({
      where: {
        id: { in: messageIds },
        telegramMessageId: { not: null },
        author: { not: ClientBotAuthor.CLIENT },
      },
      data: {
        status: ClientBotMessageStatus.PENDING,
        claimedAt: null,
        sendAt: now,
      },
    });
    await this.jobs.send(
      messageIds.map((messageId) => ({
        messageId,
        startAfter: later,
      })),
      tx,
    );
  }

  find(
    id: string,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<ClientBotMessage | null> {
    return tx.clientBotMessage.findUnique({ where: { id } });
  }

  /** `queue` with this key would give null. */
  async isQueued(dedupeKey: string): Promise<boolean> {
    const queued = await this.db.clientBotMessage.count({
      where: { dedupeKey },
    });
    return queued > 0;
  }

  /** The last messages of the chat, the oldest first. */
  async lastOf(
    chatId: string,
    since: Date,
    take: number,
  ): Promise<ClientBotMessage[]> {
    const rows = await this.db.clientBotMessage.findMany({
      where: { chatId, createdAt: { gt: since } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
    });
    return rows.reverse();
  }

  /** What the salon has told the chat last. */
  async lastKind(chatId: string): Promise<string | null> {
    const last = await this.db.clientBotMessage.findFirst({
      where: { chatId, author: { not: ClientBotAuthor.CLIENT }, ...SAID },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { kind: true },
    });
    return last?.kind ?? null;
  }

  /** Whether the dialogue has got an answer since. */
  async hasSaid(
    chatId: string,
    dialogId: string,
    since: Date,
  ): Promise<boolean> {
    const said = await this.db.clientBotMessage.count({
      where: {
        chatId,
        dialogId,
        author: ClientBotAuthor.BOT,
        createdAt: { gte: since },
      },
    });
    return said > 0;
  }

  /** The words of a button, said for the person once; null: a repeated press. */
  async noteSaid(
    chatId: string,
    text: string,
    pressedId: string,
  ): Promise<string | null> {
    const [said] = await this.db.clientBotMessage.createManyAndReturn({
      data: {
        dedupeKey: `said:${pressedId}`,
        chatId,
        author: ClientBotAuthor.CLIENT,
        kind: ClientBotEventType.TEXT.toUpperCase(),
        text,
        status: ClientBotMessageStatus.RECEIVED,
      },
      skipDuplicates: true,
      select: { id: true },
    });
    return said?.id ?? null;
  }

  /** The press has failed: Telegram brings it again, and it must not look like a repeat. */
  async forgetSaid(id: string): Promise<void> {
    await this.db.clientBotMessage.deleteMany({ where: { id } });
  }

  /** What the person came for by the link of their «Start». */
  async noteStart(
    receivedId: string,
    target: ClientBotLinkTarget,
  ): Promise<void> {
    await this.db.clientBotMessage.update({
      where: { id: receivedId },
      data: { payload: { ...target } },
    });
  }

  /** The target of the last «Start»: which service or master they want. */
  async lastStart(chatId: string): Promise<ClientBotLinkTarget> {
    const start = await this.db.clientBotMessage.findFirst({
      where: { chatId, author: ClientBotAuthor.CLIENT, kind: 'START' },
      orderBy: { createdAt: 'desc' },
      select: { payload: true },
    });
    return (start?.payload ?? {}) as ClientBotLinkTarget;
  }

  /**
   * Where the link stood that brought them, the last one that says it: a plain «Start» does not erase it. Lives as long
   * as the messages, the same 30 days the booking page remembers a touch.
   */
  async sourceOf(chatId: string): Promise<TrafficSource | null> {
    const starts = await this.db.clientBotMessage.findMany({
      where: { chatId, author: ClientBotAuthor.CLIENT, kind: 'START' },
      orderBy: { createdAt: 'desc' },
      select: { payload: true },
    });
    for (const { payload } of starts) {
      const { source } = (payload ?? {}) as ClientBotLinkTarget;
      if (source) return source;
    }
    return null;
  }

  /** Reminders of a booking already made, whatever became of them. */
  async reminderKeys(
    bookingId: string,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<string[]> {
    const rows = await tx.clientBotMessage.findMany({
      where: { bookingId, reminderKey: { not: null } },
      select: { reminderKey: true },
    });
    return rows.flatMap(({ reminderKey }) => reminderKey ?? []);
  }

  /** The message with the pressed button; null: not of this chat. */
  findByTelegram(
    chatId: string,
    telegramMessageId: number,
  ): Promise<ClientBotMessage | null> {
    return this.db.clientBotMessage.findFirst({
      where: {
        chatId,
        telegramMessageId,
        author: { not: ClientBotAuthor.CLIENT },
      },
    });
  }

  /** Whatever nobody has finished for so long has lost its job. */
  async requeueStuck(now = new Date()): Promise<number> {
    const stuck = await this.db.clientBotMessage.findMany({
      where: {
        status: {
          in: [ClientBotMessageStatus.PENDING, ClientBotMessageStatus.SENDING],
        },
        sendAt: { lt: new Date(now.getTime() - GIVE_UP_MS) },
      },
      select: { id: true },
      orderBy: { sendAt: 'asc' },
      take: 500,
    });
    await this.jobs.send(stuck.map(({ id }) => ({ messageId: id })));
    return stuck.length;
  }

  /** Photos nobody may keep any more. */
  async oldPhotos(now = new Date()): Promise<string[]> {
    const photos = await this.db.clientBotMessage.findMany({
      where: { ...old(now), photoKey: { not: null } },
      select: { photoKey: true },
    });
    return photos.flatMap(({ photoKey }) => (photoKey ? [photoKey] : []));
  }

  /** Those with a photo only when it is among `deletedPhotos`: the others are tried again. */
  async deleteOld(deletedPhotos: string[], now = new Date()): Promise<void> {
    await this.db.clientBotMessage.deleteMany({
      where: {
        ...old(now),
        OR: [{ photoKey: null }, { photoKey: { in: deletedPhotos } }],
      },
    });
  }
}

const old = (now: Date) => ({
  createdAt: { lt: subDays(now, MESSAGE_RETENTION_DAYS) },
});
