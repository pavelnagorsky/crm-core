import { Injectable } from '@nestjs/common';
import {
  ClientBotConversationStatus,
  ClientBotStatus,
  Prisma,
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

  /** How many `send` would send, by location; a location without them is absent. */
  async count(
    locationIds: string[],
    userId: string,
  ): Promise<Map<string, number>> {
    if (!locationIds.length) return new Map();
    const rows = await this.db.clientBotConversation.groupBy({
      by: ['locationId'],
      where: waitingFor(locationIds, userId),
      _count: { _all: true },
    });
    return new Map(
      rows.flatMap(({ locationId, _count }) =>
        locationId
          ? [[locationId, Math.min(_count._all, MAX_QUESTIONS)] as const]
          : [],
      ),
    );
  }

  /** A fresh card for each; how many are on their way. */
  async send(
    place: { brandId: string; locationId: string },
    person: { userId: string; linkId: string },
    now: Date,
  ): Promise<number> {
    const questions = await this.db.clientBotConversation.findMany({
      where: waitingFor([place.locationId], person.userId),
      select: { id: true },
      orderBy: { waitingSince: 'asc' },
      take: MAX_QUESTIONS,
    });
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

/** Those another person leads and those that cannot be answered in the chat are left out. */
const waitingFor = (
  locationIds: string[],
  userId: string,
): Prisma.ClientBotConversationWhereInput => ({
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
});
