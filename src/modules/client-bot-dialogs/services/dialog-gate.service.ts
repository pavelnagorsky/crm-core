import { Injectable } from '@nestjs/common';
import { ClientBotStatus } from '@prisma/client';
import { ClientBotChatWithBot } from '../../client-bot/interfaces/client-bot-chat-with-bot.type.js';
import { ClientScreen } from '../../client-bot/interfaces/client-screen.interface.js';
import { answersClients } from '../../client-bot/rules/client-bot-state.js';
import { ClientBotSettingsService } from '../../client-bot/services/client-bot-settings.service.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { DraftStep } from '../../client-bot-booking/interfaces/draft-step.interface.js';
import { chosenPlace } from '../../client-bot-booking/rules/chosen-place.js';
import {
  callUsScreen,
  closedScreen,
} from '../../client-bot-booking/rules/refusal-screens.js';
import { BotGuests } from '../../client-bot-booking/services/bot-guests.service.js';
import { BotPlaces } from '../../client-bot-booking/services/bot-places.service.js';
import { OwnVisits } from '../../client-bot-booking/services/own-visits.service.js';
import { PlaceGuide } from '../../client-bot-booking/services/place-guide.service.js';
import { ClientConversations } from '../../client-bot-conversations/services/client-conversations.service.js';
import { DialogRefusal } from '../enums/dialog-refusal.enum.js';
import { Talk } from '../interfaces/talk.interface.js';
import { DialogQuestion } from '../interfaces/dialog-question.interface.js';
import {
  buttonsScreen,
  phoneToGoOnScreen,
  whichPlaceAnswer,
} from '../rules/dialog-screens.js';
import { isGreeting } from '../rules/is-greeting.js';
import { asksBooking, asksChange } from '../rules/asks-change.js';
import { needsPerson } from '../rules/needs-person.js';
import { DialogIntake } from './dialog-intake.service.js';
import { DialogTalk } from './dialog-talk.service.js';

/** Everything the server can say itself before the model is asked. */
@Injectable()
export class DialogGate {
  constructor(
    private readonly settings: ClientBotSettingsService,
    private readonly guests: BotGuests,
    private readonly places: BotPlaces,
    private readonly guide: PlaceGuide,
    private readonly conversations: ClientConversations,
    private readonly talks: DialogTalk,
    private readonly intake: DialogIntake,
    private readonly own: OwnVisits,
    private readonly messages: ClientBotMessages,
    private readonly registry: ClientBotRegistry,
  ) {}

  /** Null: the AI is not needed, and the question is over or waits for the person. */
  async pass(
    chat: ClientBotChatWithBot,
    answerAt: Date,
    now: Date,
  ): Promise<DialogQuestion | null> {
    const { id, bot, locationId } = chat;
    const isTest = bot.status === ClientBotStatus.TESTING;
    if ((!isTest && !answersClients(bot)) || (await this.isOthers(chat, now)))
      return this.drop(id, answerAt);
    const step: DraftStep = { chat, isTest, now };
    const [guest, places, { aiEnabled }, talk] = await Promise.all([
      this.guests.of(chat, now),
      this.places.open(bot.brandId),
      this.settings.of(bot.brandId),
      this.talks.read(id, now),
    ]);
    if (!talk) return this.drop(id, answerAt);
    const say = async (screen: ClientScreen) => {
      await this.intake.answer(id, answerAt, { screen });
      return null;
    };
    const phone = () => this.places.phoneOf(bot.brandId, locationId);
    const place = chosenPlace(places, locationId);
    if (guest.isBanned) return say(callUsScreen(await phone()));
    // Nobody is asked for a location only to hear that the AI does not answer.
    const isAiOff =
      !aiEnabled ||
      (!place &&
        !isTest &&
        !(await this.registry.acceptsDialogs(bot.brandId, {
          isGuest: !guest.phone,
          isTest,
        })));
    if (!places.length || isAiOff) {
      await this.withoutAi(step, answerAt, talk, async () =>
        places.length
          ? buttonsScreen(place, talk.lastId)
          : closedScreen(await phone()),
      );
      return null;
    }
    if (isGreeting(talk.fresh)) {
      if (await this.intake.drop(id, answerAt)) await this.guide.invite(step);
      return null;
    }
    if (!place) {
      await this.intake.askFirst(id, answerAt, whichPlaceAnswer(places));
      return null;
    }
    return { step, answerAt, guest, place, places, talk };
  }

  /** The bot is silent: the person is muted, or somebody of the salon talks to them. */
  async isOthers(chat: ClientBotChatWithBot, now: Date): Promise<boolean> {
    return !!chat.mutedAt || this.conversations.isLed(chat.id, now);
  }

  /** The AI may not answer, the person hears what to do instead. */
  async refuse(
    refusal: DialogRefusal,
    { step, answerAt, place, talk }: DialogQuestion,
  ): Promise<void> {
    if (refusal === DialogRefusal.PHONE) {
      if (needsPerson(talk.fresh)) return this.passOn(step, answerAt);
      return this.intake.askFirst(step.chat.id, answerAt, {
        screen: phoneToGoOnScreen(place),
      });
    }
    await this.withoutAi(step, answerAt, talk, async () =>
      refusal === DialogRefusal.CLOSED
        ? closedScreen(place.phone)
        : buttonsScreen(place, talk.lastId),
    );
  }

  /** Rules instead of the AI: to a person, to own visits, else the buttons. */
  private async withoutAi(
    step: DraftStep,
    answerAt: Date,
    { fresh }: Talk,
    otherwise: () => Promise<ClientScreen>,
  ): Promise<void> {
    const { chat, isTest, now } = step;
    if (needsPerson(fresh)) return this.passOn(step, answerAt);
    if (asksChange(fresh)) {
      await this.own.list(step);
      await this.intake.drop(chat.id, answerAt);
      return;
    }
    const waiting =
      isTest || asksBooking(fresh)
        ? null
        : await this.conversations.waitingAnswer(chat.id, now);
    if (!waiting)
      return this.intake.answer(chat.id, answerAt, {
        screen: await otherwise(),
      });
    if (await this.isJustSaid(chat.id, waiting.kind))
      await this.intake.drop(chat.id, answerAt);
    else await this.intake.answer(chat.id, answerAt, waiting);
  }

  /** The words are with the salon already; it is said once, not after every message. */
  private async isJustSaid(chatId: string, kind?: string): Promise<boolean> {
    return !!kind && (await this.messages.lastKind(chatId)) === kind;
  }

  /** What a person has to hear reaches them without the AI too. The question ends after that: a crash repeats it. */
  private async passOn(step: DraftStep, answerAt: Date): Promise<void> {
    const { chat, isTest, now } = step;
    const waiting = isTest
      ? null
      : await this.conversations.waitingAnswer(chat.id, now);
    const isSaid = await this.isJustSaid(chat.id, waiting?.kind);
    await this.conversations.ask(step, { isSaid });
    await this.intake.drop(chat.id, answerAt);
  }

  private async drop(chatId: string, answerAt: Date): Promise<null> {
    await this.intake.drop(chatId, answerAt);
    return null;
  }
}
