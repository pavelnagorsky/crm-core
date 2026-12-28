import { Injectable, Logger } from '@nestjs/common';
import { AiFeature, ClientBotRequest, ClientBotStatus } from '@prisma/client';
import { AiSpendingService } from '../../ai-allowance/services/ai-spending.service.js';
import { AiModel } from '../../ai-model/ai-model.js';
import { AiRunCost } from '../../ai-model/interfaces/ai-run-cost.interface.js';
import { AiRunUsage } from '../../ai-model/interfaces/ai-run-usage.interface.js';
import { nothingSpent } from '../../ai-model/rules/ask-model.js';
import { ClientBotChats } from '../../client-bot/services/client-bot-chats.service.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { ClientBotSettingsService } from '../../client-bot/services/client-bot-settings.service.js';
import { BotPlace } from '../../client-bot-booking/interfaces/bot-place.interface.js';
import { DraftStep } from '../../client-bot-booking/interfaces/draft-step.interface.js';
import { chosenPlace } from '../../client-bot-booking/rules/chosen-place.js';
import { BotPlaces } from '../../client-bot-booking/services/bot-places.service.js';
import { ClientConversations } from '../../client-bot-conversations/services/client-conversations.service.js';
import { ClientDialogJob } from '../interfaces/client-dialog-job.interface.js';
import { DialogEnding } from '../interfaces/dialog-ending.interface.js';
import { DialogQuestion } from '../interfaces/dialog-question.interface.js';
import { needsPerson } from '../rules/needs-person.js';
import { brokenScreen } from '../rules/dialog-screens.js';
import { DialogSessions } from './dialog-sessions.service.js';
import { DialogAnswerer } from './dialog-answerer.service.js';
import { DialogContexts } from './dialog-context.service.js';
import { DialogGate } from './dialog-gate.service.js';
import { DialogRequests } from './dialog-requests.service.js';
import { DialogTalk } from './dialog-talk.service.js';
import { DialogSignals } from './dialog-signals.service.js';

/** One answer to the texts of a person. */
@Injectable()
export class DialogTurns {
  private readonly logger = new Logger(DialogTurns.name);

  constructor(
    private readonly chats: ClientBotChats,
    private readonly messages: ClientBotMessages,
    private readonly settings: ClientBotSettingsService,
    private readonly places: BotPlaces,
    private readonly gate: DialogGate,
    private readonly dialogs: DialogSessions,
    private readonly requests: DialogRequests,
    private readonly contexts: DialogContexts,
    private readonly answerer: DialogAnswerer,
    private readonly signals: DialogSignals,
    private readonly model: AiModel,
    private readonly spendings: AiSpendingService,
    private readonly conversations: ClientConversations,
    private readonly talks: DialogTalk,
  ) {}

  /** False: the previous answer is still being stopped, come back. */
  async answer(job: ClientDialogJob, now = new Date()): Promise<boolean> {
    const chat = await this.chats.findById(job.chatId);
    const answerAt = new Date(job.answerAt);
    if (chat?.answerAt?.getTime() !== answerAt.getTime()) return true;
    if (await this.requests.isBusy(chat.id)) return false;
    const question = await this.gate.pass(chat, answerAt, now);
    if (question) await this.ask(question);
    return true;
  }

  /** After a crash of the worker. */
  async giveUp(request: ClientBotRequest): Promise<void> {
    const { id, chatId, dialogId, sendingAt, createdAt } = request;
    // It died between the answer and its mark.
    if (sendingAt && (await this.messages.hasSaid(chatId, dialogId, sendingAt)))
      return this.requests.finish(request, {}, createdAt);
    const chat = await this.chats.findById(chatId);
    if (!chat || (await this.gate.isOthers(chat, new Date())))
      return this.requests.leave(id);
    const now = new Date();
    const isTest = chat.bot.status === ClientBotStatus.TESTING;
    const step = { chat, isTest, now, dialogId };
    const talk = await this.talks.read(chatId, now);
    const places = await this.places.open(chat.bot.brandId);
    await this.fail(request, 'LOST', {
      step,
      place: chosenPlace(places, chat.locationId),
      fresh: talk?.fresh ?? [],
    });
  }

  /** Without an answer of the AI: a person hears what they have to, the rest gets an apology. */
  private async fail(
    request: ClientBotRequest,
    errorCode: string,
    {
      step,
      place,
      fresh,
      ...end
    }: {
      step: DraftStep;
      place: BotPlace | null;
      fresh: readonly string[];
      until?: Date;
      cost?: AiRunCost;
    },
  ): Promise<void> {
    const isForPerson = needsPerson(fresh);
    if (isForPerson) await this.conversations.ask(step);
    await this.requests.fail(
      request,
      errorCode,
      isForPerson ? null : { screen: brokenScreen(place) },
      end,
    );
  }

  private async ask(question: DialogQuestion): Promise<void> {
    const { step, answerAt, guest, place, places, talk } = question;
    const { chat, isTest, now } = step;
    const { brandId } = chat.bot;
    const { guestCapOff } = await this.settings.of(brandId);
    const opened = await this.dialogs.open(
      { id: chat.id, brandId },
      answerAt,
      { isGuest: !guest.phone, guestCapOff, isTest },
      now,
    );
    if (!opened) return;
    if ('refusal' in opened) return this.gate.refuse(opened.refusal, question);
    const { request } = opened;
    const spent = nothingSpent();
    const run = this.signals.start(chat, request.id);
    let ending: DialogEnding | null = null;
    let errorCode: string | null = null;
    try {
      const context = await this.contexts.of(
        { ...step, dialogId: request.dialogId },
        guest,
        place,
        places,
        talk.fresh,
      );
      ending = await this.answerer.answer(context, talk, spent, run.signal);
    } catch (error) {
      errorCode = run.errorCode();
      if (errorCode)
        this.logger.error(
          `client bot did not answer: requestId=${request.id} steps=${spent.steps} code=${errorCode} error=${error instanceof Error ? error.message : String(error)}`,
        );
    } finally {
      run.end();
    }
    await this.record(brandId, request, spent);
    const cost = { ...spent, model: this.model.name };
    if (ending) await this.finish(request, ending, question, cost);
    else if (errorCode)
      await this.fail(request, errorCode, {
        step: { ...step, dialogId: request.dialogId },
        place,
        fresh: talk.fresh,
        until: talk.until,
        cost,
      });
    else await this.requests.leave(request.id, cost);
  }

  /** From `startSending` on a newer message waits for the next answer. */
  private async finish(
    request: ClientBotRequest,
    ending: DialogEnding,
    { step, place, talk: { fresh, until } }: DialogQuestion,
    cost: AiRunCost,
  ): Promise<void> {
    const { id, chatId } = request;
    const chat = await this.chats.findById(chatId);
    // Somebody of the salon has come meanwhile: what they leave to the bot, they give back.
    if (
      !chat ||
      (await this.gate.isOthers(chat, new Date())) ||
      !(await this.requests.startSending(request, until))
    )
      return this.requests.leave(id, cost);
    try {
      await ending.act();
    } catch (error) {
      this.logger.error(
        `answer of a client bot is not sent: requestId=${id} error=${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      return this.fail(request, 'NOT_SENT', {
        step: { ...step, dialogId: request.dialogId },
        place,
        fresh,
        until,
        cost,
      });
    }
    await this.requests.finish(request, ending, until, cost);
  }

  private async record(
    brandId: string,
    { id }: ClientBotRequest,
    spent: AiRunUsage,
  ): Promise<void> {
    if (!spent.steps) return;
    try {
      await this.spendings.record(
        { brandId, feature: AiFeature.CLIENT_BOOKING },
        spent,
      );
    } catch (error) {
      this.logger.error(
        `AI spending is not recorded: requestId=${id} error=${String(error)}`,
      );
    }
  }
}
