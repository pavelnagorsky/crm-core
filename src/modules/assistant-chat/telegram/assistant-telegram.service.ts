import { Injectable, Logger } from '@nestjs/common';
import { AssistantRequest, Prisma } from '@prisma/client';
import { StaffNoticeCardPayload } from '../../staff-notifications/interfaces/staff-notice-card-payload.interface.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { TelegramRecipient } from '../../telegram/interfaces/telegram-recipient.interface.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { TelegramLinksService } from '../../telegram/services/telegram-links.service.js';
import { DRAFT_REPEAT_MS } from '../constants/assistant-chat.constants.js';
import { THINKING_TEXT } from '../constants/progress-texts.js';

interface AssistantProgress {
  show(text: string): void;
  /** After it nothing comes over the answer: a message on its way has arrived. */
  end(): Promise<void>;
}

/** The dialogue in the chat of the bot: the growing message, the end of a request, the cards a question comes from. */
@Injectable()
export class AssistantTelegramService {
  private readonly logger = new Logger(AssistantTelegramService.name);

  constructor(
    private readonly cards: TelegramCardsService,
    private readonly links: TelegramLinksService,
  ) {}

  /** Telegram hides the growing message, so the same words are repeated. A lost one hurts nothing. */
  showProgress({
    userId,
    draftId,
  }: Pick<AssistantRequest, 'userId' | 'draftId'>): AssistantProgress {
    let words = THINKING_TEXT;
    // One after another: an older text never comes over a newer one. One waits at most, it takes the latest words: a
    // slow Telegram must not hold the answer.
    let sending = Promise.resolve();
    let isWaiting = false;
    let isEnded = false;
    const send = () => {
      if (isWaiting) return;
      isWaiting = true;
      sending = sending
        .then(() => {
          isWaiting = false;
          return isEnded
            ? undefined
            : this.cards.showDraft(userId, draftId, words);
        })
        .catch((error: unknown) =>
          this.logger.warn(`assistant draft is not shown: ${String(error)}`),
        );
    };
    send();
    const repeat = setInterval(send, DRAFT_REPEAT_MS);
    return {
      show: (text) => {
        if (text === words) return;
        words = text;
        send();
      },
      end: () => {
        isEnded = true;
        clearInterval(repeat);
        return sending;
      },
    };
  }

  /** Null: the person has no chat with the bot any more. */
  async recipient(userId: string): Promise<TelegramRecipient | null> {
    return (await this.cards.liveLinks([userId])).get(userId) ?? null;
  }

  /** The person opened a screen of the bot after the moment. */
  async openedSince(userId: string, at: Date): Promise<boolean> {
    const link = await this.links.findByUser(userId);
    return !!link?.screenOpenedAt && link.screenOpenedAt > at;
  }

  /** The end of the request in the chat, `AssistantCardBuilder` draws it. */
  async sendEnd(
    { id, brandId }: Pick<AssistantRequest, 'id' | 'brandId'>,
    { linkId }: TelegramRecipient,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await this.cards.create(
      [
        {
          linkId,
          kind: TelegramCardKind.ASSISTANT,
          dedupeKey: `assistant:${id}`,
          brandId,
          locationId: null,
          bookingId: null,
          sourceId: id,
          payload: {},
          silent: false,
          sendAt: new Date(),
          expiresAt: null,
        },
      ],
      tx,
    );
  }

  /** The same message as it is now: its action was closed not by a press under it. */
  redrawEnd(requestId: string, tx: Prisma.TransactionClient): Promise<void> {
    return this.cards.refreshSource(TelegramCardKind.ASSISTANT, requestId, tx);
  }

  /** The review a card of the person is about; null for another card and one that is gone. */
  async reviewOf(
    cardId: string,
    userId: string,
  ): Promise<{
    reviewId: string;
    brandId: string;
    locationId: string;
  } | null> {
    const card = await this.cards.findOwn(cardId, userId);
    const { reviewId } = (card?.payload ??
      {}) as Partial<StaffNoticeCardPayload>;
    if (!card?.locationId || !reviewId) return null;
    const { brandId, locationId } = card;
    return { reviewId, brandId, locationId };
  }
}
