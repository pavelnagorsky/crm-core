import { Injectable, Logger } from '@nestjs/common';
import {
  ClientBotMessage,
  ClientBotMessageStatus,
  ClientBotStatus,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { postponeSeconds } from '../../telegram/utils/postpone-seconds.js';
import { screenHash } from '../../telegram/utils/screen-hash.js';
import { MESSAGE_TEXT_LENGTH } from '../constants/client-bot.constants.js';
import {
  CLAIM_MS,
  GIVE_UP_MS,
} from '../constants/client-bot-queue.constants.js';
import { ClientBotMessageKind } from '../enums/client-bot-message-kind.enum.js';
import { ClientBotSendStatus } from '../enums/client-bot-send-status.enum.js';
import { ClientBotMessageFailed } from '../events/client-bot.events.js';
import { ClientBotChatWithBot } from '../interfaces/client-bot-chat-with-bot.type.js';
import { ClientBotSendAnswer } from '../interfaces/client-bot-send-answer.type.js';
import { ClientScreen } from '../interfaces/client-screen.interface.js';
import { screenText } from '../rules/client-screen.js';
import { ClientBotAccesses } from './client-bot-accesses.service.js';
import { ClientBotHealth } from './client-bot-health.service.js';
import { ClientBotProcessClient } from './client-bot-process.client.js';
import { ClientBotRegistry } from './client-bot-registry.service.js';

type Claimed = ClientBotMessage & {
  chat: ClientBotChatWithBot;
  claimedAt: Date;
};

/** Kinds a replaced bot may still send. */
const LAST_WORDS: readonly string[] = [
  ClientBotMessageKind.MOVED,
  ClientBotMessageKind.FAREWELL,
];

/**
 * Brings one message in Telegram to its current words. Whoever takes the message first sends it: the request that made
 * it or a job of the queue. The call to Telegram is outside any transaction; a crash between it and the write may give a
 * second message, Telegram has no protection from that.
 */
@Injectable()
export class ClientBotSender {
  private readonly logger = new Logger(ClientBotSender.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly registry: ClientBotRegistry,
    private readonly accesses: ClientBotAccesses,
    private readonly telegram: ClientBotProcessClient,
    private readonly health: ClientBotHealth,
    private readonly publisher: DomainEventPublisher,
  ) {}

  /** Null: done, or somebody else is doing it. A number: run again after so many seconds. */
  async process(messageId: string, now = new Date()): Promise<number | null> {
    const message = await this.claim(messageId, now);
    if (typeof message === 'number' || !message) return message;
    try {
      return await this.sendClaimed(message, now);
    } catch (error) {
      await this.release(message, now);
      throw error;
    }
  }

  /** Nobody repeats it any more. */
  async giveUp(messageId: string): Promise<void> {
    const message = await this.db.clientBotMessage.findFirst({
      where: { id: messageId, status: ClientBotMessageStatus.PENDING },
      include: { chat: { include: { bot: true } } },
    });
    if (!message) return;
    if (message.telegramMessageId === null)
      return this.fail(message, 'given up');
    // Only its new words are lost: the news itself is in the chat.
    await this.db.clientBotMessage.updateMany({
      where: { id: messageId, status: ClientBotMessageStatus.PENDING },
      data: { status: ClientBotMessageStatus.SENT },
    });
  }

  private async claim(
    messageId: string,
    now: Date,
  ): Promise<Claimed | number | null> {
    const claimedAt = now;
    const stale = new Date(now.getTime() - CLAIM_MS);
    const { count } = await this.db.clientBotMessage.updateMany({
      where: {
        id: messageId,
        sendAt: { lte: now },
        OR: [
          { status: ClientBotMessageStatus.PENDING },
          { status: ClientBotMessageStatus.SENDING, claimedAt: { lt: stale } },
        ],
      },
      data: { status: ClientBotMessageStatus.SENDING, claimedAt },
    });
    const message = await this.db.clientBotMessage.findUnique({
      where: { id: messageId },
      include: { chat: { include: { bot: true } } },
    });
    if (!message) return null;
    if (count) return { ...message, claimedAt };
    if (message.status === ClientBotMessageStatus.PENDING)
      return postponeSeconds((message.sendAt.getTime() - now.getTime()) / 1000);
    // Taken by another sender: come back in case it does not finish.
    return message.status === ClientBotMessageStatus.SENDING
      ? CLAIM_MS / 1000
      : null;
  }

  private async sendClaimed(
    message: Claimed,
    now: Date,
  ): Promise<number | null> {
    const { chat } = message;
    const { bot } = chat;
    const isFirst = message.telegramMessageId === null;
    const refusal = this.refusal(message, now);
    if (refusal) return this.stop(message, refusal);

    const screen = await this.registry
      .builderOf(message.kind)
      .build(message, chat, now);
    if (!screen) return this.close(message, isFirst);

    const hash = screenHash(screen);
    if (!isFirst && message.sentHash === hash) {
      await this.finish(message, {});
      return null;
    }
    const answer = await this.telegram.send(this.accesses.of(bot), {
      chatId: Number(chat.telegramUserId),
      messageId: message.telegramMessageId,
      silent: message.silent,
      screen,
    });
    return this.applyAnswer(message, screen, hash, answer, now);
  }

  /** The message is with the person whatever its owner does next. */
  private async tellDelivered(message: Claimed): Promise<void> {
    try {
      await this.registry.builderOf(message.kind).delivered?.(message);
    } catch (error) {
      this.logger.error(
        `delivery of a client bot message is not noted: messageId=${message.id} error=${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Why the message must not go to Telegram; null: it may. */
  private refusal(message: Claimed, now: Date): string | null {
    const { chat } = message;
    const { bot } = chat;
    if (chat.blockedAt) return 'blocked';
    if (bot.brokenAt) return 'bot is broken';
    if (
      bot.status === ClientBotStatus.REPLACED &&
      !LAST_WORDS.includes(message.kind)
    )
      return 'bot is replaced';
    if (message.telegramMessageId !== null) return null;
    // A paused bot gets no news (`findForNews`), yet a person may still move and cancel in it.
    if (this.isNotice(message) && bot.status === ClientBotStatus.TESTING)
      return 'bot is not opened';
    if (message.expiresAt && message.expiresAt < now) return 'late';
    return null;
  }

  private async applyAnswer(
    message: Claimed,
    screen: ClientScreen,
    hash: string,
    answer: ClientBotSendAnswer,
    now: Date,
  ): Promise<number | null> {
    const isFirst = message.telegramMessageId === null;
    switch (answer.status) {
      case ClientBotSendStatus.SENT:
        await this.finish(message, {
          telegramMessageId: answer.messageId,
          sentHash: hash,
          text: Array.from(screenText(screen))
            .slice(0, MESSAGE_TEXT_LENGTH)
            .join(''),
        });
        await this.tellDelivered(message);
        return null;
      case ClientBotSendStatus.BLOCKED:
        await this.db.clientBotChat.updateMany({
          where: { id: message.chatId, blockedAt: null },
          data: { blockedAt: now },
        });
        return this.stop(message, 'blocked');
      case ClientBotSendStatus.GONE:
        if (isFirst) return this.stop(message, 'chat is gone');
        // The person deleted it: the same words go as a new message.
        await this.postpone(message, now, {
          telegramMessageId: null,
          busySince: null,
        });
        return 1;
      case ClientBotSendStatus.REJECTED:
        this.logger.error(
          `telegram refused a message of a client bot: messageId=${message.id} kind=${message.kind}`,
        );
        return this.stop(message, 'rejected');
      case ClientBotSendStatus.RETRY: {
        const next = new Date(
          now.getTime() + postponeSeconds(answer.after) * 1000,
        );
        const busySince = message.busySince ?? now;
        if (isFirst && next.getTime() - busySince.getTime() > GIVE_UP_MS)
          return this.stop(message, 'telegram is busy');
        await this.postpone(message, next, { busySince });
        return postponeSeconds(answer.after);
      }
      case ClientBotSendStatus.UNAUTHORIZED: {
        if (!(await this.health.renewToken(message.chat.bot)))
          return this.stop(message, 'token is not taken');
        await this.postpone(message, now);
        return 1;
      }
    }
  }

  /** Not sent and never will be; one already in the chat stays as it is. */
  private async stop(message: Claimed, reason: string): Promise<null> {
    if (message.telegramMessageId !== null) await this.finish(message, {});
    else await this.fail(message, reason);
    return null;
  }

  private async fail(message: ClientBotMessage, reason: string): Promise<void> {
    await this.db.$transaction(async () => {
      const { count } = await this.db.clientBotMessage.updateMany({
        where: {
          id: message.id,
          status:
            message.status === ClientBotMessageStatus.PENDING
              ? ClientBotMessageStatus.PENDING
              : ClientBotMessageStatus.SENDING,
        },
        data: { status: ClientBotMessageStatus.FAILED },
      });
      const { isNotice, tellsFailure } = this.registry.builderOf(message.kind);
      if (!count || !(isNotice || tellsFailure)) return;
      const chat = await this.db.clientBotChat.findUniqueOrThrow({
        where: { id: message.chatId },
        select: { bot: { select: { brandId: true } } },
      });
      await this.publisher.publish(ClientBotMessageFailed, {
        brandId: chat.bot.brandId,
        actor: SYSTEM_ACTOR,
        data: {
          messageId: message.id,
          kind: message.kind,
          bookingId: message.bookingId,
        },
      });
    });
    this.logger.log(
      `client bot message is not sent: messageId=${message.id} kind=${message.kind} reason=${reason}`,
    );
  }

  /** The builder has nothing to say: not a failure. */
  private async close(message: Claimed, isFirst: boolean): Promise<null> {
    await this.finish(
      message,
      isFirst ? { status: ClientBotMessageStatus.FAILED } : {},
    );
    return null;
  }

  /** A refresh asked for meanwhile has made it PENDING again: only its own claim is closed. */
  private async finish(
    message: Claimed,
    data: Partial<
      Pick<
        ClientBotMessage,
        'telegramMessageId' | 'sentHash' | 'text' | 'status'
      >
    >,
  ): Promise<void> {
    const { status = ClientBotMessageStatus.SENT, ...facts } = data;
    if (Object.keys(facts).length)
      await this.db.clientBotMessage.updateMany({
        where: { id: message.id },
        data: facts,
      });
    await this.db.clientBotMessage.updateMany({
      where: ownClaim(message),
      data: { status, claimedAt: null },
    });
  }

  private async postpone(
    message: Claimed,
    sendAt: Date,
    data: { telegramMessageId?: null; busySince?: Date | null } = {},
  ): Promise<void> {
    await this.db.clientBotMessage.updateMany({
      where: ownClaim(message),
      data: {
        ...data,
        status: ClientBotMessageStatus.PENDING,
        claimedAt: null,
        sendAt,
      },
    });
  }

  /** The outcome is unknown: the queue tries again. */
  private release(message: Claimed, now: Date): Promise<void> {
    return this.postpone(message, now);
  }

  private isNotice(message: ClientBotMessage): boolean {
    return this.registry.builderOf(message.kind).isNotice ?? false;
  }
}

const ownClaim = (message: Claimed) => ({
  id: message.id,
  status: ClientBotMessageStatus.SENDING,
  claimedAt: message.claimedAt,
});
