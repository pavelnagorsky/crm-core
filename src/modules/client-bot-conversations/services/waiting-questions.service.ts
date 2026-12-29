import { Injectable } from '@nestjs/common';
import {
  ClientBotConversation,
  ClientBotConversationStatus,
  ClientBotStatus,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';

/** More than a person answers one by one in a chat. */
const MAX_QUESTIONS = 50;

/** «Вопросы клиентов» of the team bot: questions of locations this person may answer right now. */
@Injectable()
export class WaitingQuestions {
  constructor(
    private readonly db: DatabaseService,
    private readonly cards: TelegramCardsService,
  ) {}

  /** The longest wait first. Those another person leads and those that cannot be answered in the chat are left out. */
  find(
    locationIds: string[],
    userId: string,
  ): Promise<ClientBotConversation[]> {
    return this.db.clientBotConversation.findMany({
      where: {
        locationId: { in: locationIds },
        waitingSince: { not: null },
        OR: [
          { status: ClientBotConversationStatus.WAITING },
          { status: ClientBotConversationStatus.HUMAN, staffUserId: userId },
        ],
        chat: {
          mutedAt: null,
          blockedAt: null,
          bot: { brokenAt: null, status: { not: ClientBotStatus.REPLACED } },
        },
      },
      orderBy: { waitingSince: 'asc' },
      take: MAX_QUESTIONS,
    });
  }

  /** A fresh card for each; how many are on their way. */
  async send(
    place: { brandId: string; locationId: string },
    person: { userId: string; linkId: string },
    now: Date,
  ): Promise<number> {
    const questions = await this.find([place.locationId], person.userId);
    return this.db.$transaction((tx) =>
      this.cards.create(
        questions.map(({ id }) => ({
          ...place,
          linkId: person.linkId,
          kind: TelegramCardKind.CLIENT_QUESTION,
          dedupeKey: null,
          bookingId: null,
          sourceId: id,
          payload: {},
          silent: false,
          sendAt: now,
          expiresAt: null,
        })),
        tx,
      ),
    );
  }
}
