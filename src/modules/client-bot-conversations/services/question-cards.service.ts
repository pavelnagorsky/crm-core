import { Injectable, OnModuleInit } from '@nestjs/common';
import {
  ClientBotConversation,
  ClientBotConversationStatus,
  TelegramCard,
} from '@prisma/client';
import { timeText, weekdayDayText } from '../../../shared/time/date-text.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AccessService } from '../../access/services/access.service.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { ClientBotChatWithBot } from '../../client-bot/interfaces/client-bot-chat-with-bot.type.js';
import { ClientBotChats } from '../../client-bot/services/client-bot-chats.service.js';
import { ClientBotPhotos } from '../../client-bot/services/client-bot-photos.service.js';
import { ClientBotWords } from '../../client-bot/services/client-bot-words.service.js';
import { LocationService } from '../../location/services/location.service.js';
import {
  answersRequests,
  staffPrincipal,
} from '../../staff-notifications/rules/staff-principal.rules.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { ClientQuestionCard } from '../../telegram/interfaces/client-question-card.interface.js';
import { TelegramCardBuilder } from '../../telegram/interfaces/telegram-card-builder.interface.js';
import { TelegramScreen } from '../../telegram/interfaces/telegram-screen.type.js';
import { TelegramCabinetLinks } from '../../telegram/services/telegram-cabinet-links.service.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { QuestionCardPayload } from '../interfaces/question-card-payload.interface.js';
import { CARD_TEXTS } from '../constants/conversation.constants.js';
import { isLed } from '../rules/conversation-rules.js';
import { questionCard, withdrawnQuestion } from '../rules/question-card.js';
import { unreachableBy } from '../rules/unreachable.js';
import { ConversationStore } from './conversation-store.service.js';
import { DialogGuests } from './dialog-guests.service.js';
import { StaffNames } from './staff-names.service.js';
import { WorkSchedules } from './work-schedules.service.js';

const { CLOSED, HUMAN } = ClientBotConversationStatus;

/** The question of a client in the bot of the team, as each person may see it now. */
@Injectable()
export class QuestionCards implements TelegramCardBuilder, OnModuleInit {
  constructor(
    private readonly store: ConversationStore,
    private readonly said: ClientBotWords,
    private readonly schedules: WorkSchedules,
    private readonly chats: ClientBotChats,
    private readonly photos: ClientBotPhotos,
    private readonly guests: DialogGuests,
    private readonly names: StaffNames,
    private readonly brands: BrandService,
    private readonly locations: LocationService,
    private readonly access: AccessService,
    private readonly links: TelegramCabinetLinks,
    private readonly cards: TelegramCardsService,
  ) {}

  onModuleInit(): void {
    this.cards.registerBuilder(TelegramCardKind.CLIENT_QUESTION, this);
  }

  /** The contact of a client must go from the chat of a closed business too. */
  sendsWhenClosed({ messageId }: TelegramCard): boolean {
    return messageId !== null;
  }

  /** Nothing of the client. */
  withdrawn({ sourceId }: TelegramCard): TelegramScreen {
    return { kind: 'clientQuestion', data: withdrawnQuestion(sourceId ?? '') };
  }

  /**
   * A card on its way is not needed when somebody has answered meanwhile, unless the client still waits after the
   * reminder: then a colleague may take over.
   */
  async build(
    card: TelegramCard,
    userId: string,
    now: Date,
  ): Promise<TelegramScreen | null> {
    const { sourceId, messageId } = card;
    const { afterReply = false, note } = card.payload as QuestionCardPayload;
    const conversation = sourceId && (await this.store.find(sourceId));
    if (!conversation || !conversation.locationId) return null;
    const access = await this.access.userAccess(userId);
    if (
      !access ||
      !answersRequests(staffPrincipal(userId, access), conversation.locationId)
    )
      return messageId === null ? null : this.withdrawn(card);
    const data = await this.of(conversation, userId, now);
    const isLate =
      !!conversation.waitingSince &&
      !!conversation.remindedAt &&
      !!data?.actions.includes('takeOver');
    const isNeeded = afterReply || isLate || data?.actions.includes('reply');
    if (!data || (messageId === null && !isNeeded)) return null;
    return {
      kind: 'clientQuestion',
      data:
        note && messageId === null
          ? { ...data, notes: [...data.notes, note] }
          : data,
    };
  }

  /** Null: the chat or the location is gone. */
  async of(
    conversation: ClientBotConversation,
    userId: string,
    now = new Date(),
  ): Promise<ClientQuestionCard | null> {
    const { id, status, staffUserId, locationId } = conversation;
    const chat = await this.chats.findById(conversation.chatId);
    const [location] = await this.locations.findActiveByIds(
      locationId ? [locationId] : [],
    );
    if (!chat || !location) return null;
    const isWaiting = status !== CLOSED && !!conversation.waitingSince;
    const [schedule, guest, words] = await Promise.all([
      this.schedules.of(location.id),
      this.guests.of(chat, now),
      isWaiting
        ? this.said.forPerson(chat.id, conversation.createdAt, CARD_TEXTS)
        : [],
    ]);
    const leaderId =
      status === HUMAN && isLed(conversation, schedule, now)
        ? staffUserId
        : null;
    const photoKey = words.findLast((message) => message.photoKey)?.photoKey;
    return questionCard({
      id,
      status,
      name: chat.name,
      phone: guest.phone,
      placeName: await this.placeName(chat, location.name),
      isMuted: !!chat.mutedAt,
      unreachable: unreachableBy(chat),
      leader: leaderId
        ? {
            name: await this.names.of(leaderId),
            isViewer: leaderId === userId,
          }
        : null,
      isWaiting,
      isReminded: !!conversation.remindedAt,
      isReleased: !!conversation.releasedAt,
      texts: words.map(({ text }) => text),
      booking:
        guest.bookedAt && visitTime(guest.bookedAt, location.timezone, now),
      photoUrl: photoKey ? await this.photos.url(photoKey) : null,
      historyUrl: this.links.clientDialog(location.id, chat.id),
    });
  }

  /** «Локон, Центр»: a person may work in several businesses. */
  private async placeName(
    { bot: { brandId } }: ClientBotChatWithBot,
    locationName: string,
  ): Promise<string> {
    const brandName = await this.brands.findName(brandId);
    return [brandName, locationName].filter(Boolean).join(', ');
  }
}

/** «суббота, 2 января, 18:30». */
function visitTime(startAt: Date, timezone: string, now: Date): string {
  const day = TimeUtils.zonedDateStr(startAt, timezone);
  return `${weekdayDayText(day, timezone, now)}, ${timeText(startAt, timezone)}`;
}
