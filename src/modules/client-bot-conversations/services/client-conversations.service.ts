import { Injectable } from '@nestjs/common';
import {
  ClientBotConversation,
  ClientBotConversationStatus,
  Prisma,
} from '@prisma/client';
import { BillingFacade } from '../../billing/billing.facade.js';
import { ClientBotAnswer } from '../../client-bot/interfaces/client-bot-answer.interface.js';
import { ClientBotChatWithBot } from '../../client-bot/interfaces/client-bot-chat-with-bot.type.js';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { ClientBotChats } from '../../client-bot/services/client-bot-chats.service.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { ClientBotPhones } from '../../client-bot/services/client-bot-phones.service.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { BotPlace } from '../../client-bot-booking/interfaces/bot-place.interface.js';
import { DraftStep } from '../../client-bot-booking/interfaces/draft-step.interface.js';
import { chosenPlace } from '../../client-bot-booking/rules/chosen-place.js';
import { newMessage } from '../../client-bot-booking/rules/step-of.js';
import { BotPlaces } from '../../client-bot-booking/services/bot-places.service.js';
import {
  ADMIN_PROMPT_MS,
  CHANGE_ATTEMPTS,
} from '../constants/conversation.constants.js';
import {
  afterClientCall,
  afterClientWords,
  closed,
  isLed,
  isStale,
} from '../rules/conversation-rules.js';
import {
  callSalonScreen,
  passedAnswer,
  passedText,
  promptScreen,
  testScreen,
  whichPlaceAnswer,
} from '../rules/client-words.js';
import { ConversationStore } from './conversation-store.service.js';
import { QuestionNotices } from './question-notices.service.js';
import { WordsLeft } from './words-left.service.js';
import { WorkSchedules } from './work-schedules.service.js';

const { WAITING, HUMAN, CLOSED } = ClientBotConversationStatus;

/** What a client says to the people of the salon, and whether the bot has to be silent. */
@Injectable()
export class ClientConversations {
  constructor(
    private readonly store: ConversationStore,
    private readonly notices: QuestionNotices,
    private readonly schedules: WorkSchedules,
    private readonly messages: ClientBotMessages,
    private readonly phones: ClientBotPhones,
    private readonly registry: ClientBotRegistry,
    private readonly places: BotPlaces,
    private readonly billing: BillingFacade,
    private readonly words: WordsLeft,
    private readonly chats: ClientBotChats,
  ) {}

  /**
   * True: the text went to a person, the bot is silent. A question that only waits takes the text too, but the bot goes
   * on: false.
   */
  async takeText(turn: ClientBotTurn): Promise<boolean> {
    const { chat, isTest, now } = turn;
    if (chat.mutedAt) return true;
    if (this.isForAdmin(chat, now)) {
      await this.ask(newMessage(turn));
      return true;
    }
    return !isTest && (await this.addWords(chat, now))?.status === HUMAN;
  }

  /** Somebody of the salon leads the talk now. */
  async isLed(chatId: string, now: Date): Promise<boolean> {
    const open = await this.store.findOpen(chatId);
    return !!open && isLed(open, await this.schedules.of(open.locationId), now);
  }

  /** «Администратор»: the next text goes to a person. */
  async prompt(step: DraftStep): Promise<void> {
    if (!step.isTest && !(await this.isAnswered(step.chat, step.now)))
      return this.refuse(step);
    await this.chats.expectQuestion(step.chat.id, step.now);
    await this.answer(step, { screen: promptScreen() });
  }

  /** Passes the last words of the client on, into the open conversation or a new one, and tells the client so. */
  async ask(step: DraftStep): Promise<void> {
    const { chat, isTest, now } = step;
    const places = await this.places.listed(chat.bot.brandId);
    const place = chosenPlace(places, chat.locationId);
    if (isTest) {
      const text = await this.passed(place?.id ?? null, now);
      await this.answer(step, { screen: testScreen(text) });
    } else {
      if (!(await this.isAnswered(chat, now))) return this.refuse(step);
      const locationId = await this.locationFor(chat, places, place, now);
      if (!locationId)
        return places.length
          ? this.answer(step, whichPlaceAnswer(places))
          : this.refuse(step);
      const conversation = await this.pass(chat, locationId, now);
      if (!conversation) return this.refuse(step);
      await this.answer(
        step,
        passedAnswer(await this.passed(conversation.locationId, now)),
      );
    }
    await this.chats.forgetQuestion(chat.id);
  }

  /** Where the open question is, else the chosen place; null: the client has to choose one. A stale question is closed. */
  private async locationFor(
    chat: ClientBotChatWithBot,
    places: readonly BotPlace[],
    place: BotPlace | null,
    now: Date,
  ): Promise<string | null> {
    const open = await this.store.findOpen(chat.id);
    const isOld = (talk: ClientBotConversation) =>
      isStale(
        talk,
        places.map(({ id }) => id),
        place?.id ?? null,
      );
    if (open && !isOld(open)) return open.locationId;
    if (open && place)
      await this.store.change(open.id, (talk) =>
        isOld(talk) ? closed(now) : null,
      );
    return place?.id ?? null;
  }

  /** Words or a photo for the open conversation; it after them, null: none is open. */
  async addWords(
    chat: ClientBotChatWithBot,
    now: Date,
  ): Promise<ClientBotConversation | null> {
    const open = await this.store.findOpen(chat.id);
    if (!open) return null;
    const changed = await this.store.change(
      open.id,
      (state, schedule) => afterClientWords(state, schedule, now),
      async (tx, conversation) => {
        if (conversation.status === HUMAN)
          await this.notices.tellLeader(conversation, chat, now, tx);
        if (conversation.status !== WAITING) return;
        // The lead has just ended: the rest of the team has not heard of this wait.
        if (!conversation.remindedAt)
          await this.notices.tellTeam(conversation, chat, false, tx);
        // These words are for the bot anyway, the earlier ones were for the person.
        if (conversation.waitingSince! < now)
          await this.words.giveBack(conversation, now, tx);
      },
    );
    const current = changed ?? (await this.store.find(open.id));
    if (!current || current.status === CLOSED) return null;
    if (!changed) await this.store.redraw(open.id);
    else if (current.status === WAITING)
      await this.registry.resumeDialog(chat.id);
    return current;
  }

  /** «Администратор» was the last press, not long ago. */
  isForAdmin({ asksAdminAt }: ClientBotChatWithBot, now: Date): boolean {
    return (
      !!asksAdminAt && now.getTime() - asksAdminAt.getTime() <= ADMIN_PROMPT_MS
    );
  }

  /** Null: too many questions of people without a phone today. */
  private async pass(
    chat: ClientBotChatWithBot,
    locationId: string,
    now: Date,
  ): Promise<ClientBotConversation | null> {
    const guest = await this.phones.guestOf(chat.id, undefined, now);
    const tellTeam = (
      tx: Prisma.TransactionClient,
      conversation: ClientBotConversation,
    ) =>
      conversation.status === WAITING
        ? this.notices.tellTeam(conversation, chat, false, tx)
        : conversation.status === HUMAN
          ? this.notices.tellLeader(conversation, chat, now, tx)
          : Promise.resolve();
    for (let attempt = 1; attempt <= CHANGE_ATTEMPTS; attempt++) {
      const open = await this.store.findOpen(chat.id);
      if (!open) {
        const created = await this.store.open(
          {
            chatId: chat.id,
            locationId,
            waitingSince: now,
            guestOf: guest ? undefined : chat.bot.brandId,
            now,
          },
          tellTeam,
        );
        if (created) return created === 'LIMIT' ? null : created;
        continue;
      }
      const changed = await this.store.change(
        open.id,
        (state, schedule) => afterClientCall(state, schedule, now),
        tellTeam,
      );
      const current = changed ?? (await this.store.find(open.id));
      if (!current || current.status === CLOSED) continue;
      if (!changed) await this.store.redraw(open.id);
      return current;
    }
    throw new Error(`question is not passed on: chatId=${chat.id}`);
  }

  private async isAnswered(
    chat: ClientBotChatWithBot,
    now: Date,
  ): Promise<boolean> {
    if (
      chat.mutedAt ||
      (await this.billing.isBrandBlocked(chat.bot.brandId, now))
    )
      return false;
    if (await this.store.findOpen(chat.id)) return true;
    const guest = await this.phones.guestOf(chat.id, undefined, now);
    return !!guest || !(await this.store.isGuestLimit(chat.bot.brandId, now));
  }

  private async passed(locationId: string | null, now: Date): Promise<string> {
    return passedText(await this.schedules.of(locationId), now);
  }

  private async refuse(step: DraftStep): Promise<void> {
    const { chat } = step;
    await this.answer(step, {
      screen: callSalonScreen(
        await this.places.phoneOf(chat.bot.brandId, chat.locationId),
      ),
    });
    await this.chats.forgetQuestion(chat.id);
  }

  private async answer(
    { chat, instead, dialogId }: DraftStep,
    answer: Pick<ClientBotAnswer, 'screen' | 'kind' | 'choices'>,
  ): Promise<void> {
    await this.messages.answer(chat.id, { ...answer, instead, dialogId });
  }
}
