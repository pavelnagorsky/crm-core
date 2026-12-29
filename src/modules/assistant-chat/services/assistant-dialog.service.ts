import { Injectable } from '@nestjs/common';
import { AssistantRequest } from '@prisma/client';
import {
  INTERNAL_ERROR,
  RATE_LIMITED,
} from '../../assistant-tools/constants/tool-error-messages.js';
import { textStart } from '../../../shared/utils/text-start.js';
import { ToolAudience } from '../../assistant-tools/enums/tool-audience.enum.js';
import { ToolKind } from '../../assistant-tools/enums/tool-kind.enum.js';
import { ToolContext } from '../../assistant-tools/interfaces/tool-context.interface.js';
import { ToolRecord } from '../../assistant-tools/interfaces/tool-record.interface.js';
import { CabinetPage } from '../../assistant-tools/enums/cabinet-page.enum.js';
import { ToolExecutor } from '../../assistant-tools/services/tool-executor.service.js';
import {
  ADMIN_MAX_STEPS,
  ANSWER_LIMIT,
  MAX_STEPS,
  MAX_TOOL_CALLS_PER_STEP,
  TOOL_ANSWERS_LIMIT,
  TOOL_ANSWER_LIMIT,
} from '../constants/assistant-chat.constants.js';
import { PROGRESS_TEXTS, THINKING_TEXT } from '../constants/progress-texts.js';
import {
  AiCompletion,
  AiMessage,
  AiToolCall,
  AiToolSpec,
} from '../../ai-model/interfaces/ai-model.interface.js';
import { AssistantAnswer } from '../interfaces/assistant-answer.interface.js';
import { AiModel } from '../../ai-model/ai-model.js';
import { assistantPrompt } from '../rules/assistant-prompt.js';
import {
  askModel,
  readCall,
  repeatableCalls,
} from '../../ai-model/rules/ask-model.js';
import { AiRunUsage } from '../../ai-model/interfaces/ai-run-usage.interface.js';
import {
  hasHiddenContacts,
  hideContacts,
} from '../../ai-model/rules/hide-contacts.js';
import { answerFault } from '../rules/answer-fault.js';
import { onlyAsks, saysNothing, withSaidBefore } from '../rules/asks-back.js';
import { actionChoices } from '../rules/action-view.js';
import { answerRecords } from '../rules/answer-records.js';
import { asksMore, shownBefore, withoutShown } from '../rules/asks-more.js';
import { NOT_HERE, notHereSpec, readNotHere } from '../rules/not-here.js';
import { takeRest, withRest } from '../rules/rest-of-request.js';
import { HistoryRow, historyMessages } from '../rules/history-messages.js';
import { OFFER_CHOICES, readChoices } from '../rules/offer-choices.js';
import { OFF_TOPIC, OFF_TOPIC_ANSWER } from '../rules/off-topic.js';
import { toolSpec } from '../../ai-model/rules/tool-spec.js';
import { AssistantContextService } from './assistant-context.service.js';
import { AssistantOpenedService } from './assistant-opened.service.js';
import { AssistantPagesService } from './assistant-pages.service.js';

/** Its answer is in the prompt already. */
const CONTEXT_TOOL = 'get_context';

interface DialogRun {
  request: Pick<AssistantRequest, 'userId' | 'brandId'> & { text: string };
  /** Earlier questions with their answers, the oldest first. */
  history: HistoryRow[];
  spending: AiRunUsage;
  signal: AbortSignal;
  onProgress: (text: string) => void;
}

/** Without the dates and the ids of the locations the model would guess; lost rights are an answer of their own. */
const NO_CONTEXT = new Set([INTERNAL_ERROR, RATE_LIMITED]);

/** What one question works with. */
interface Toolbox {
  ctx: ToolContext;
  specs: AiToolSpec[];
  /** Names of the tools that change something: they are only offered. */
  actions: Set<string>;
  /** Pages of the cabinet the person may be sent to. */
  pages: CabinetPage[];
  /** What the tools have named so far. */
  read: ToolRecord[];
  /** Ids «ещё» must not repeat. */
  shown: ReadonlySet<string>;
  onProgress: (text: string) => void;
}

/** A call either ends the talk or gives the model something to read. */
type CallResult = { answer: AssistantAnswer } | { forModel: string };

/** From a question to an answer: the model asks for tools, the server runs them with the rights of the person. */
@Injectable()
export class AssistantDialogService {
  constructor(
    private readonly contexts: AssistantContextService,
    private readonly opened: AssistantOpenedService,
    private readonly pages: AssistantPagesService,
    private readonly tools: ToolExecutor,
    private readonly model: AiModel,
  ) {}

  async answer(run: DialogRun, now = new Date()): Promise<AssistantAnswer> {
    const read: ToolRecord[] = [];
    const answer = await this.talk(run, read, now);
    // A button next to a question would look like a variant of the answer to it.
    return answer.action || answer.clarifies
      ? answer
      : { ...answer, records: answerRecords(answer.text, read) };
  }

  private async talk(
    run: DialogRun,
    read: ToolRecord[],
    now: Date,
  ): Promise<AssistantAnswer> {
    const { request, history, spending, signal, onProgress } = run;
    const { ctx, personName } = await this.contexts.build(
      request.userId,
      request.brandId,
      now,
    );
    const context = await this.tools.execute(CONTEXT_TOOL, {}, ctx);
    if (context.errorCode && NO_CONTEXT.has(context.errorCode))
      throw new Error(`no context for the question: ${context.errorCode}`);
    const opened = await this.opened.line(
      request.brandId,
      ctx,
      history.at(-1)?.finishedAt ?? null,
    );
    const isAdmin = ctx.audiences.includes(ToolAudience.PLATFORM);
    const maxSteps = isAdmin ? ADMIN_MAX_STEPS : MAX_STEPS;
    const messages: AiMessage[] = [
      {
        role: 'system',
        content: assistantPrompt({
          personName,
          context: hideContacts(
            [context.text, opened].filter(Boolean).join('\n'),
          ),
          adminOfBrand: isAdmin ? request.brandId : null,
        }),
      },
      ...historyMessages(history, now),
      { role: 'user', content: request.text },
    ];
    const toolbox = this.toolbox(ctx, {
      read,
      shown: asksMore(request.text) ? shownBefore(history) : new Set(),
      onProgress,
    });
    const told = messages.filter(({ role }) => role === 'assistant');
    let left = TOOL_ANSWERS_LIMIT;
    let isUnread = true;
    let isRewritten = false;

    for (let step = 1; step <= maxSteps; step++) {
      const isLast = step === maxSteps || left <= 0;
      if (isLast) messages.push(...LAST_STEP);
      const said = await askModel(
        this.model,
        {
          messages,
          tools: toolbox.specs,
          mayCallTools: !isLast,
          signal,
        },
        spending,
      );
      if (isLast || !said.toolCalls.length) {
        const fault = saysNothing(said.text)
          ? ONLY_WHAT_NEXT
          : faultOf(said.text, told, messages, toolbox);
        if (!fault && (isLast || !isUnread)) return plainAnswer(said);
        if (fault && (isLast || isRewritten)) return UNCLEAR_ANSWER;
        // A faulty answer has not been told to read first.
        if (!fault) isUnread = false;
        isRewritten = fault !== null;
        messages.push(
          { role: 'assistant', content: said.text, toolCalls: [] },
          { role: 'user', content: fault ? rewriteRequest(fault) : READ_FIRST },
        );
        continue;
      }
      isUnread = false;

      messages.push({
        role: 'assistant',
        content: said.text,
        toolCalls: repeatableCalls(said.toolCalls),
      });
      const extra = extraCalls(said.toolCalls, toolbox.actions);
      for (const call of said.toolCalls) {
        signal.throwIfAborted();
        const mistake = extra.get(call);
        let result: CallResult = mistake
          ? { forModel: mistake }
          : await this.handle(call, said.text, toolbox);
        if ('answer' in result) {
          const { answer } = result;
          // An action is worded by the server.
          const fault =
            !answer.action &&
            faultOf(
              [answer.text, ...answer.choices].join('\n'),
              told,
              messages,
              toolbox,
            );
          if (!fault) return answer;
          result = { forModel: rewriteRequest(fault) };
        }
        const content = cut(
          hideContacts(result.forModel),
          Math.min(TOOL_ANSWER_LIMIT, left),
          'Ответ обрезан, показано не всё: уточните запрос.',
        );
        left -= content.length;
        messages.push({ role: 'tool', callId: call.id, content });
      }
      onProgress(THINKING_TEXT);
    }
    throw new Error('unreachable: the last step always answers');
  }

  private async handle(
    call: AiToolCall,
    /** What the model wrote next to its calls. */
    said: string,
    { ctx, actions, pages, read, shown, onProgress }: Toolbox,
  ): Promise<CallResult> {
    const input = readCall(call);
    if (input === undefined)
      return { forModel: 'Неверный вход: нужен JSON по схеме инструмента.' };
    if (call.name === OFF_TOPIC.name) return { answer: OFF_TOPIC_ANSWER };
    if (call.name === NOT_HERE) {
      const said = readNotHere(input, pages);
      if (!said)
        return { forModel: 'Человек этого не увидел. Нужен what по схеме.' };
      const { text, page, locationId } = said;
      const link = page && this.pages.link(page, ctx, locationId);
      if (page && !link)
        return {
          forModel:
            'Человек этого не увидел. Филиалов несколько: нужен location_id того, о котором речь. Неясно, о каком, - спроси через offer_choices.',
        };
      return {
        answer: { text, choices: [], clarifies: false, ...(link && { link }) },
      };
    }
    if (call.name === OFFER_CHOICES.name) {
      const choices = readChoices(input);
      if ('mistake' in choices)
        return {
          forModel: `Человек этого не увидел. ${choices.mistake} Повтори в text весь ответ, со списком и цифрами.`,
        };
      const { answer } = choices;
      const text = withSaidBefore(said, answer.text);
      return saysNothing(text)
        ? { forModel: rewriteRequest(ONLY_WHAT_NEXT) }
        : { answer: { ...answer, text: cutAnswer(text) } };
    }
    onProgress(PROGRESS_TEXTS[call.name] ?? THINKING_TEXT);
    if (actions.has(call.name)) return this.offer(call.name, input, ctx);
    const { text, records } = await this.tools.execute(call.name, input, ctx);
    read.push(...(records ?? []));
    return { forModel: withoutShown(text, shown) };
  }

  /** An action ends the answer: the server words it and shows the button. A refusal goes back to the model. */
  private async offer(
    tool: string,
    said: unknown,
    ctx: ToolContext,
  ): Promise<CallResult> {
    const { input: rawInput, rest } = takeRest(said);
    if (hasHiddenContacts(JSON.stringify(rawInput)))
      return {
        forModel:
          'Во входе скрытый телефон или почта: так они сотрутся. Уберите эти поля, они останутся прежними. Если без них нельзя - скажите, что это делают в кабинете.',
      };
    const checked = await this.tools.preview(tool, rawInput, ctx);
    if ('refusal' in checked) return { forModel: checked.refusal.text };
    const { preview, input } = checked;
    return {
      answer: {
        text: preview.titles.ask,
        choices: actionChoices({ preview, rest }),
        clarifies: false,
        action: { tool, input, preview, rest },
      },
    };
  }

  private toolbox(
    ctx: ToolContext,
    talk: Pick<Toolbox, 'read' | 'shown' | 'onProgress'>,
  ): Toolbox {
    const visible = this.tools
      .visible(ctx)
      .filter(({ name }) => name !== CONTEXT_TOOL);
    // An administrator of Klendo has the whole API for the rest.
    const hasPages = !ctx.audiences.includes(ToolAudience.PLATFORM);
    const pages = hasPages ? this.pages.open(ctx) : [];
    return {
      ...talk,
      ctx,
      pages,
      specs: [
        ...visible.map((tool) =>
          tool.kind === ToolKind.WRITE
            ? withRest(toolSpec(tool))
            : toolSpec(tool),
        ),
        OFFER_CHOICES,
        OFF_TOPIC,
        ...(hasPages ? [notHereSpec(pages)] : []),
      ],
      actions: new Set(
        visible
          .filter(({ kind }) => kind === ToolKind.WRITE)
          .map(({ name }) => name),
      ),
    };
  }
}

const ENDING_CALLS: ReadonlySet<string> = new Set([
  OFFER_CHOICES.name,
  OFF_TOPIC.name,
  NOT_HERE,
]);

const ONLY_WHAT_NEXT =
  'В нём только «Что дальше?», а ответа на просьбу нет. Напиши весь ответ целиком, со списком и цифрами.';

/** Calls of one step that are not run, with the words for the model. */
function extraCalls(
  calls: readonly AiToolCall[],
  actions: ReadonlySet<string>,
): Map<AiToolCall, string> {
  const offered = calls.filter(({ name }) => actions.has(name));
  const ends = calls.filter(({ name }) => ENDING_CALLS.has(name));
  return new Map([
    // It would end the answer before the model has read what the others found.
    ...(ends.length < calls.length ? ends : []).map(
      (call) =>
        [
          call,
          'Человек этого не увидел: сначала прочитай ответы других инструментов, потом заверши ответ отдельным вызовом.',
        ] as const,
    ),
    ...calls
      .slice(MAX_TOOL_CALLS_PER_STEP)
      .map(
        (call) =>
          [
            call,
            'Слишком много вызовов сразу. Повторите этот отдельно.',
          ] as const,
      ),
    // The first one would end the answer, and nobody would hear of the others.
    ...(offered.length > 1 ? offered : []).map(
      (call) =>
        [
          call,
          'Только одно действие за ответ. Вызови первое, а остальное из просьбы человека напиши в его rest_of_request.',
        ] as const,
    ),
  ]);
}

/** A question in words clarifies too: the person answers it for free. */
const plainAnswer = ({ text, isCut }: AiCompletion): AssistantAnswer => ({
  text:
    isCut && text.length <= ANSWER_LIMIT
      ? `${text}...\n\n${LONG}`
      : cutAnswer(text),
  choices: [],
  clarifies: onlyAsks(text),
});

/**
 * Without it a model that wanted to read on gives nothing or the words of its next search. The word of the assistant is
 * for the services that refuse a question right after the answer of a tool.
 */
const LAST_STEP: AiMessage[] = [
  { role: 'assistant', content: 'Проверено.', toolCalls: [] },
  {
    role: 'user',
    content:
      'Инструментов больше нет. Ответь на мой вопрос словами по тому, что уже известно, а если чего-то узнать не вышло, скажи это одной короткой фразой.',
  },
];

/**
 * To an answer given without a look at the data: a model sometimes says «записей нет» or a number out of the earlier
 * talk. Said once, then the answer is taken, so a greeting costs one more short step.
 */
const READ_FIRST =
  'Этот ответ дан без инструментов. Если в нём есть что-то о записях, клиентах, сменах, деньгах, лимитах или других данных, прочитай их инструментом сейчас, даже если они были в прошлых ответах, и ответь на мой вопрос заново. Если данные не нужны, повтори ответ слово в слово. Об этой проверке не упоминай.';

const rewriteRequest = (fault: string) =>
  `Человек этого не увидел. ${fault} Ответь на мой вопрос заново без этой ошибки или вызови подходящий инструмент. Об этой проверке не упоминай.`;

const UNCLEAR_ANSWER: AssistantAnswer = {
  text: 'Не получилось ответить. Спросите, пожалуйста, другими словами.',
  choices: [],
  clarifies: false,
  isFree: true,
};

/** The words of the person and refused answers prove nothing. `told`: answers of the model already shown. */
const faultOf = (
  text: string,
  told: readonly AiMessage[],
  messages: readonly AiMessage[],
  { specs }: Toolbox,
) =>
  answerFault(text, {
    read: [
      ...told,
      ...messages.filter(({ role }) => role === 'system' || role === 'tool'),
    ]
      .map(({ content }) => content)
      .join('\n'),
    tools: specs.map(({ name }) => name),
  });

const LONG = 'Ответ длинный, это его начало. Уточните вопрос.';

const cutAnswer = (text: string) => cut(text, ANSWER_LIMIT, LONG);

/** By a line, so that a word or an id is not broken, unless one long line is most of it; `note` says that it is not all. */
function cut(text: string, limit: number, note: string): string {
  if (text.length <= limit) return text;
  const head = textStart(text, limit);
  const end = head.lastIndexOf('\n');
  return `${end > limit / 2 ? head.slice(0, end) : head}\n\n${note}`.trim();
}
