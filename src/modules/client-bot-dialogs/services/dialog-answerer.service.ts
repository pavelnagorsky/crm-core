import { Injectable, Logger } from '@nestjs/common';
import { AiModel } from '../../ai-model/ai-model.js';
import {
  AiMessage,
  AiToolCall,
} from '../../ai-model/interfaces/ai-model.interface.js';
import { AiRunUsage } from '../../ai-model/interfaces/ai-run-usage.interface.js';
import {
  askModel,
  readCall,
  repeatableCalls,
} from '../../ai-model/rules/ask-model.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { ClientConversations } from '../../client-bot-conversations/services/client-conversations.service.js';
import { textStart } from '../../../shared/utils/text-start.js';
import {
  DIALOG_CALLS_PER_STEP,
  DIALOG_STEPS,
  DIALOG_TOOL_ANSWER_LENGTH,
} from '../constants/dialog-limits.constants.js';
import { ClientToolAnswer } from '../interfaces/client-tool-answer.type.js';
import { DialogContext } from '../interfaces/dialog-context.interface.js';
import { DialogEnding } from '../interfaces/dialog-ending.interface.js';
import { DialogRead } from '../interfaces/dialog-read.type.js';
import { Talk } from '../interfaces/talk.interface.js';
import {
  DIALOG_PROMPT,
  LAST_STEP,
  rewriteRequest,
} from '../rules/dialog-prompt.js';
import { sayingAnswer } from '../rules/dialog-screens.js';
import { SalonFacts } from '../interfaces/salon-facts.interface.js';
import { ReplyFacts } from '../interfaces/reply-facts.interface.js';
import { besideWords, replyFault, tidyReply } from '../rules/reply-guard.js';
import { daysData, salonData } from '../rules/salon-data.js';
import { CALL_ADMIN, besideOf } from '../tools/beside.js';
import { DialogTools } from './dialog-tools.service.js';
import { ReplyVerifier } from './reply-verifier.service.js';

type Verify = (text: string, after?: string | null) => Promise<string | null>;

/** From the texts of a client to one ending. Sends nothing itself: whoever is late must stay silent. */
@Injectable()
export class DialogAnswerer {
  private readonly logger = new Logger(DialogAnswerer.name);

  constructor(
    private readonly model: AiModel,
    private readonly tools: DialogTools,
    private readonly messages: ClientBotMessages,
    private readonly verifier: ReplyVerifier,
    private readonly conversations: ClientConversations,
  ) {}

  async answer(
    context: DialogContext,
    talk: Talk,
    spent: AiRunUsage,
    signal: AbortSignal,
  ): Promise<DialogEnding> {
    const { now } = context.step;
    const salon = JSON.stringify(salonData(context.facts));
    const bookings = context.bookings.map(({ ref, text }) => ({ ref, text }));
    const asked = JSON.stringify({
      ...daysData(context.facts, now),
      phone_is_shared: context.guest.phone !== null,
      bookings,
      talk_before: talk.before,
      fresh: talk.fresh,
    });
    const messages: AiMessage[] = [
      { role: 'system', content: DIALOG_PROMPT },
      { role: 'system', content: salon },
      { role: 'user', content: asked },
    ];
    const read: DialogRead = {
      // The words of the bot are not facts: they may repeat the client.
      data: `${salon} ${JSON.stringify([
        daysData(context.facts, now),
        bookings,
        talk.serverButtons,
        talk.before.filter(({ who }) => who === 'admin'),
      ])}`,
      fresh: talk.fresh.join('\n'),
      client: JSON.stringify([
        talk.fresh,
        talk.before.filter(({ who }) => who === 'client'),
      ]),
    };
    let mayRewrite = true;
    const verify = (text: string, after: string | null = null) =>
      this.verifier.faultOf(text, after, read.data, talk, spent, signal);
    const check = (reply: { text: string; choices: string[] }) =>
      this.check(reply, context, read, verify);

    for (let step = 1; step <= DIALOG_STEPS; step++) {
      const isLast = step === DIALOG_STEPS;
      if (isLast) messages.push({ role: 'user', content: LAST_STEP });
      const said = await askModel(
        this.model,
        {
          messages,
          tools: this.tools.specs,
          mayCallTools: !isLast,
          signal,
        },
        spent,
      );
      const calls = isLast ? [] : personLast(said.toolCalls);
      if (!calls.length) {
        const result = said.isCut
          ? { fault: 'Ответ слишком длинный и оборвался.' }
          : await check({ text: said.text, choices: [] });
        if ('ending' in result) return result.ending;
        if (!mayRewrite || isLast) break;
        mayRewrite = false;
        messages.push(
          { role: 'assistant', content: said.text, toolCalls: [] },
          { role: 'user', content: rewriteRequest(result.fault) },
        );
        continue;
      }

      messages.push({
        role: 'assistant',
        content: said.text,
        toolCalls: repeatableCalls(calls),
      });
      for (const [index, call] of calls.entries()) {
        signal.throwIfAborted();
        const result =
          index < DIALOG_CALLS_PER_STEP
            ? await this.call(call, context)
            : { forModel: 'Слишком много вызовов сразу. Повторите отдельно.' };
        if ('ending' in result) {
          return this.withBeside(
            result.ending,
            besideOf(call, calls),
            context,
            read,
            verify,
          );
        }
        let content: string;
        if ('forModel' in result) {
          content = textStart(result.forModel, DIALOG_TOOL_ANSWER_LENGTH);
          read.data += ` ${content}`;
        } else {
          const checked = await check(result);
          if ('ending' in checked) return checked.ending;
          content = rewriteRequest(checked.fault);
        }
        messages.push({ role: 'tool', callId: call.id, content });
      }
    }
    return this.passOn(context);
  }

  private call(
    call: AiToolCall,
    context: DialogContext,
  ): Promise<ClientToolAnswer> {
    const input = readCall(call);
    return input === undefined
      ? Promise.resolve({ forModel: 'Неверный вход: нужен JSON по схеме.' })
      : this.tools.run(call.name, input, context);
  }

  /** By their look first: it costs nothing. */
  private async check(
    said: { text: string; choices: string[] },
    { step, facts, isForPerson }: DialogContext,
    read: DialogRead,
    verify: Verify,
  ): Promise<{ ending: DialogEnding } | { fault: string }> {
    const text = tidyReply(said.text);
    const whole = [text, ...said.choices].join('\n');
    const fault =
      replyFault(whole, factsOf(read, facts)) ?? (await verify(whole));
    if (fault) return { fault };
    const act = () =>
      this.messages.answer(step.chat.id, {
        ...sayingAnswer(text, said.choices),
        dialogId: step.dialogId,
      });
    return {
      ending: isForPerson
        ? {
            isPassedOn: true,
            act: async () => {
              await act();
              await this.conversations.ask(step);
            },
          }
        : { act },
    };
  }

  /** The other things of the same message: words first, then the person, then what the tool shows, for its buttons. */
  private async withBeside(
    ending: DialogEnding,
    { words, asksAdmin }: ReturnType<typeof besideOf>,
    context: DialogContext,
    read: DialogRead,
    verify: Verify,
  ): Promise<DialogEnding> {
    const { step, facts, isForPerson } = context;
    if (isForPerson && ending.isOffTopic) return this.passOn(context);
    const { text, isOpen } = besideWords(words);
    const isFalse =
      !!text &&
      (!!replyFault(text, factsOf(read, facts)) ||
        (await this.isUnfounded(text, ending, verify)));
    // The model wanted to answer and had nothing to answer with: that is a question for a person.
    const isPassedOn = asksAdmin || isForPerson || isOpen || isFalse;
    return {
      ...ending,
      act: async () => {
        if (text && !isFalse)
          await this.messages.answer(step.chat.id, {
            ...sayingAnswer(text, []),
            dialogId: step.dialogId,
          });
        if (isPassedOn && !ending.isPassedOn)
          await this.conversations.ask(step);
        await ending.act();
      },
    };
  }

  /** The tool is chosen already: a check that fails or is late only costs the words. */
  private async isUnfounded(
    text: string,
    { isPassedOn }: DialogEnding,
    verify: Verify,
  ): Promise<boolean> {
    try {
      return !!(await verify(
        text,
        isPassedOn
          ? 'The rest of the question is passed to a person of the salon.'
          : 'Free times, a visit or bookings with buttons.',
      ));
    } catch (error) {
      this.logger.warn(`words beside a tool are not checked: ${String(error)}`);
      return true;
    }
  }

  /** The bot has no answer it may give: a person has. */
  private passOn({ step }: DialogContext): DialogEnding {
    return { act: () => this.conversations.ask(step) };
  }
}

/** Called with another tool, a person is asked beside it. */
function personLast(calls: AiToolCall[]): AiToolCall[] {
  const isAdmin = ({ name }: AiToolCall) => name === CALL_ADMIN;
  return [...calls.filter((call) => !isAdmin(call)), ...calls.filter(isAdmin)];
}

function factsOf(read: DialogRead, { place }: SalonFacts): ReplyFacts {
  return {
    ...read,
    links: [place.mapUrl, place.pageUrl].filter((link) => link !== null),
  };
}
