import { Injectable, Logger } from '@nestjs/common';
import { TelegramCard, TelegramCardStatus, TelegramLink } from '@prisma/client';
import { subDays } from 'date-fns';
import { DatabaseService } from '../../../database/database.service.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { CARD_RETENTION_DAYS } from '../constants/telegram.constants.js';
import { TelegramOutboxStatus } from '../enums/telegram-outbox-status.enum.js';
import { TelegramCardJobData } from '../interfaces/telegram-card-job-data.type.js';
import { TelegramOutboxAnswer } from '../interfaces/telegram-outbox-answer.type.js';
import { TelegramReplacedNotice } from '../interfaces/telegram-replaced-notice.interface.js';
import { TelegramScreen } from '../interfaces/telegram-screen.type.js';
import { postponeSeconds } from '../utils/postpone-seconds.js';
import { screenHash } from '../utils/screen-hash.js';
import { TelegramCardBuilders } from './telegram-card-builders.service.js';
import { TelegramLinksService } from './telegram-links.service.js';
import { TelegramOutboxClient } from './telegram-outbox.client.js';

/**
 * One job of the queue: brings the message in the chat to the current state of its card. The queue runs one job of a
 * card at a time, so what is read here is what the chat shows. The call to the bot is outside any transaction; a crash
 * between it and the write may give a second message, Telegram has no protection from that.
 */
@Injectable()
export class TelegramCardSender {
  private readonly logger = new Logger(TelegramCardSender.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly links: TelegramLinksService,
    private readonly billing: BillingFacade,
    private readonly builders: TelegramCardBuilders,
    private readonly outbox: TelegramOutboxClient,
  ) {}

  /** Null: done. A number: run the job again after so many seconds. */
  process(data: TelegramCardJobData, now = new Date()): Promise<number | null> {
    return 'replaced' in data
      ? this.sendReplaced(data.replaced, now)
      : this.sendCard(data.cardId, data.force ?? false, now);
  }

  private async sendCard(
    cardId: string,
    force: boolean,
    now: Date,
  ): Promise<number | null> {
    const found = await this.db.telegramCard.findFirst({
      where: {
        id: cardId,
        status: { not: TelegramCardStatus.CLOSED },
        createdAt: { gte: subDays(now, CARD_RETENTION_DAYS) },
      },
      include: { link: true },
    });
    if (!found) return null;
    const { link, ...card } = found;

    if (card.messageId === null) {
      const early = card.sendAt.getTime() - now.getTime();
      // A refresh before the time, or a clock behind the database's one.
      if (early > 0) return postponeSeconds(early / 1000);
      if (card.expiresAt && card.expiresAt < now)
        return this.closeUnsent(card, 'late');
    }
    const builder = this.builders.of(card.kind);
    if (!(await this.links.isLive(link)))
      return card.messageId !== null && builder.withdrawn
        ? this.withdraw(card, link, builder.withdrawn(card))
        : this.closeUnsent(card, 'link is not live');

    if (
      !builder.sendsWhenClosed?.(card) &&
      (await this.billing.isBrandBlocked(card.brandId, now))
    )
      return this.closeUnsent(card, 'business is closed');

    const screen = await builder.build(card, link.userId, now);
    if (!screen) return this.closeUnsent(card, 'nothing to show');

    const hash = screenHash(screen);
    if (card.messageId !== null && !force && card.sentHash === hash)
      return null;
    // The person may have opened something else in this message while the screen was built.
    if (card.messageId !== null && !(await this.isOpen(card.id))) return null;
    const answer = await this.outbox.send({
      chatId: Number(link.chatId),
      messageId: card.messageId,
      silent: card.silent,
      screen,
    });
    return this.applyAnswer(card, link, hash, answer);
  }

  /** The last edit of the message: the person has no way back to it. */
  private async withdraw(
    card: TelegramCard,
    link: TelegramLink,
    screen: TelegramScreen,
  ): Promise<number | null> {
    const answer = await this.outbox.send({
      chatId: Number(link.chatId),
      messageId: card.messageId,
      silent: true,
      screen,
    });
    const postponed = await this.applyAnswer(
      card,
      link,
      screenHash(screen),
      answer,
    );
    if (postponed === null) await this.close(card.id);
    return postponed;
  }

  private async applyAnswer(
    card: TelegramCard,
    link: TelegramLink,
    hash: string,
    answer: TelegramOutboxAnswer,
  ): Promise<number | null> {
    switch (answer.status) {
      case TelegramOutboxStatus.SENT:
        // Many: the person may have disconnected meanwhile, and the card is gone.
        await this.db.telegramCard.updateMany({
          where: { id: card.id },
          data: {
            messageId: answer.messageId,
            sentHash: hash,
            status: TelegramCardStatus.SENT,
          },
        });
        return null;
      case TelegramOutboxStatus.BLOCKED:
        await this.links.remove(link.id);
        this.logger.log(`telegram link removed: reason=blocked id=${link.id}`);
        return null;
      case TelegramOutboxStatus.GONE:
        await this.close(card.id);
        return null;
      case TelegramOutboxStatus.RETRY:
        return postponeSeconds(answer.after);
      case TelegramOutboxStatus.REJECTED:
        // An edit was refused, the message is still in the chat: the next change of the card may pass.
        if (card.messageId === null) await this.close(card.id);
        this.logger.error(
          `telegram refused a card: cardId=${card.id} kind=${card.kind}`,
        );
        return null;
    }
  }

  private async sendReplaced(
    notice: TelegramReplacedNotice,
    now: Date,
  ): Promise<number | null> {
    if (new Date(notice.until) < now) return null;
    const screen: TelegramScreen = {
      kind: 'replaced',
      data: { account: notice.account, url: notice.url },
    };
    const answer = await this.outbox.send({
      chatId: notice.chatId,
      messageId: null,
      silent: false,
      screen,
    });
    if (answer.status === TelegramOutboxStatus.RETRY)
      return postponeSeconds(answer.after);
    if (answer.status === TelegramOutboxStatus.REJECTED)
      this.logger.error('telegram refused a card: kind=replaced');
    return null;
  }

  /** A card that will not be sent; one already in the chat stays as it is. */
  private async closeUnsent(card: TelegramCard, reason: string): Promise<null> {
    if (card.messageId === null) {
      await this.close(card.id);
      this.logger.log(
        `telegram card is not sent: cardId=${card.id} reason=${reason}`,
      );
    }
    return null;
  }

  private async isOpen(cardId: string): Promise<boolean> {
    const count = await this.db.telegramCard.count({
      where: { id: cardId, status: { not: TelegramCardStatus.CLOSED } },
    });
    return count > 0;
  }

  private async close(cardId: string): Promise<void> {
    await this.db.telegramCard.updateMany({
      where: { id: cardId },
      data: { status: TelegramCardStatus.CLOSED },
    });
  }
}
