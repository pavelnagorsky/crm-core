import { Injectable } from '@nestjs/common';
import { ClientBotStatus } from '@prisma/client';
import { ClientBotChatWithBot } from '../../client-bot/interfaces/client-bot-chat-with-bot.type.js';
import { ClientScreen } from '../../client-bot/interfaces/client-screen.interface.js';
import { answersClients } from '../../client-bot/rules/client-bot-state.js';
import { ClientBotSettingsService } from '../../client-bot/services/client-bot-settings.service.js';
import { DraftStep } from '../../client-bot-booking/interfaces/draft-step.interface.js';
import { chosenPlace } from '../../client-bot-booking/rules/chosen-place.js';
import {
  callUsScreen,
  closedScreen,
} from '../../client-bot-booking/rules/refusal-screens.js';
import { BotGuests } from '../../client-bot-booking/services/bot-guests.service.js';
import { BotPlaces } from '../../client-bot-booking/services/bot-places.service.js';
import { PlaceGuide } from '../../client-bot-booking/services/place-guide.service.js';
import { ClientConversations } from '../../client-bot-conversations/services/client-conversations.service.js';
import { DialogRefusal } from '../enums/dialog-refusal.enum.js';
import { DialogQuestion } from '../interfaces/dialog-question.interface.js';
import {
  buttonsScreen,
  phoneToGoOnScreen,
  whichPlaceAnswer,
} from '../rules/dialog-screens.js';
import { isGreeting } from '../rules/is-greeting.js';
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
    if (!places.length || !aiEnabled) {
      if (!needsPerson(talk.fresh))
        return say(
          places.length ? buttonsScreen(place) : closedScreen(await phone()),
        );
      await this.passOn(step, answerAt);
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
    if (needsPerson(talk.fresh)) return this.passOn(step, answerAt);
    const { chat } = step;
    if (refusal === DialogRefusal.PHONE)
      return this.intake.askFirst(chat.id, answerAt, {
        screen: phoneToGoOnScreen(place),
      });
    await this.intake.answer(chat.id, answerAt, {
      screen:
        refusal === DialogRefusal.CLOSED
          ? closedScreen(place.phone)
          : buttonsScreen(place),
    });
  }

  /** What a person has to hear reaches them without the AI too. The question ends after that: a crash repeats it. */
  private async passOn(step: DraftStep, answerAt: Date): Promise<void> {
    await this.conversations.ask(step);
    await this.intake.drop(step.chat.id, answerAt);
  }

  private async drop(chatId: string, answerAt: Date): Promise<null> {
    await this.intake.drop(chatId, answerAt);
    return null;
  }
}
