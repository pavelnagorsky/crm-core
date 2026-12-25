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
  AiCompletionInput,
  AiMessage,
  AiToolCall,
  AiUsage,
  AiToolSpec,
} from '../interfaces/ai-model.interface.js';
import {
  AssistantAnswer,
  AssistantSpending,
} from '../interfaces/assistant-answer.interface.js';
import { AiModel, AiRefusal } from '../model/ai-model.js';
import { assistantPrompt } from '../rules/assistant-prompt.js';
import { lostUsage } from '../rules/estimate-usage.js';
import { hasHiddenContacts, hideContacts } from '../rules/hide-contacts.js';
import { HistoryRow, historyMessages } from '../rules/history-messages.js';
import { OFFER_CHOICES, readChoices } from '../rules/offer-choices.js';
import { toolSpec } from '../rules/tool-spec.js';
import { AssistantContextService } from './assistant-context.service.js';

/** Its answer is in the prompt already. */
const CONTEXT_TOOL = 'get_context';

interface DialogRun {
  request: Pick<AssistantRequest, 'userId' | 'brandId'> & { text: string };
  /** Earlier questions with their answers, the oldest first. */
  history: HistoryRow[];
  spending: AssistantSpending;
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
  onProgress: (text: string) => void;
}

/** A call either ends the talk or gives the model something to read. */
type CallResult = { answer: AssistantAnswer } | { forModel: string };

/** From a question to an answer: the model asks for tools, the server runs them with the rights of the person. */
@Injectable()
export class AssistantDialogService {
  constructor(
    private readonly contexts: AssistantContextService,
    private readonly tools: ToolExecutor,
    private readonly model: AiModel,
  ) {}

  async answer(run: DialogRun, now = new Date()): Promise<AssistantAnswer> {
    const { request, history, spending, signal, onProgress } = run;
    const { ctx, personName } = await this.contexts.build(
      request.userId,
      request.brandId,
      now,
    );
    const context = await this.tools.execute(CONTEXT_TOOL, {}, ctx);
    if (context.errorCode && NO_CONTEXT.has(context.errorCode))
      throw new Error(`no context for the question: ${context.errorCode}`);
    const isAdmin = ctx.audiences.includes(ToolAudience.PLATFORM);
    const maxSteps = isAdmin ? ADMIN_MAX_STEPS : MAX_STEPS;
    const messages: AiMessage[] = [
      {
        role: 'system',
        content: assistantPrompt({
          personName,
          context: hideContacts(context.text),
          adminOfBrand: isAdmin ? request.brandId : null,
        }),
      },
      ...historyMessages(history, now),
      { role: 'user', content: request.text },
    ];
    const toolbox = this.toolbox(ctx, onProgress);
    let left = TOOL_ANSWERS_LIMIT;
    let isUnread = true;

    for (let step = 1; step <= maxSteps; step++) {
      const isLast = step === maxSteps || left <= 0;
      if (isLast) messages.push(...LAST_STEP);
      const said = await this.complete(
        {
          messages,
          tools: toolbox.specs,
          mayCallTools: !isLast,
          signal,
        },
        spending,
      );
      if (isLast) return plainAnswer(said);
      if (!said.toolCalls.length) {
        if (!isUnread) return plainAnswer(said);
        isUnread = false;
        messages.push(
          { role: 'assistant', content: said.text, toolCalls: [] },
          { role: 'user', content: READ_FIRST },
        );
        continue;
      }
      isUnread = false;

      messages.push({
        role: 'assistant',
        content: said.text,
        // Broken JSON sent back makes some services refuse the whole request.
        toolCalls: said.toolCalls.map((call) =>
          parse(call) === undefined ? { ...call, arguments: '{}' } : call,
        ),
      });
      const extra = extraCalls(said.toolCalls, toolbox.actions);
      for (const call of said.toolCalls) {
        signal.throwIfAborted();
        const mistake = extra.get(call);
        const result: CallResult = mistake
          ? { forModel: mistake }
          : await this.handle(call, toolbox);
        if ('answer' in result) return result.answer;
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

  /** One step of the model. An empty answer happens by chance, so it is asked for once more. */
  private async complete(
    input: AiCompletionInput,
    spending: AssistantSpending,
  ): Promise<AiCompletion> {
    for (let attempt = 1; attempt <= 2; attempt++) {
      input.signal.throwIfAborted();
      const said = await this.model.complete(input).catch((error: unknown) => {
        // Broken off on the way: the service may have answered, so it is counted as paid for.
        if (!(error instanceof AiRefusal)) spend(spending, lostUsage(input));
        throw error;
      });
      spend(spending, said.usage);
      if (said.text || (input.mayCallTools && said.toolCalls.length))
        return said;
    }
    throw new Error('the model gave an empty answer');
  }

  private async handle(
    call: AiToolCall,
    { ctx, actions, onProgress }: Toolbox,
  ): Promise<CallResult> {
    const input = parse(call);
    if (input === undefined)
      return { forModel: 'Неверный вход: нужен JSON по схеме инструмента.' };
    if (call.name === OFFER_CHOICES.name) {
      const choices = readChoices(input);
      return 'mistake' in choices
        ? { forModel: choices.mistake }
        : {
            answer: { ...choices.answer, text: cutAnswer(choices.answer.text) },
          };
    }
    onProgress(PROGRESS_TEXTS[call.name] ?? THINKING_TEXT);
    if (actions.has(call.name)) return this.offer(call.name, input, ctx);
    const { text } = await this.tools.execute(call.name, input, ctx);
    return { forModel: text };
  }

  /** An action ends the answer: the server words it and shows the button. A refusal goes back to the model. */
  private async offer(
    tool: string,
    rawInput: unknown,
    ctx: ToolContext,
  ): Promise<CallResult> {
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
        choices: preview.other ? [preview.other] : [],
        clarifies: false,
        action: { tool, input, preview },
      },
    };
  }

  private toolbox(
    ctx: ToolContext,
    onProgress: Toolbox['onProgress'],
  ): Toolbox {
    const visible = this.tools
      .visible(ctx)
      .filter(({ name }) => name !== CONTEXT_TOOL);
    return {
      ctx,
      specs: [...visible.map(toolSpec), OFFER_CHOICES],
      actions: new Set(
        visible
          .filter(({ kind }) => kind === ToolKind.WRITE)
          .map(({ name }) => name),
      ),
      onProgress,
    };
  }
}

/** Calls of one step that are not run, with the words for the model. */
function extraCalls(
  calls: readonly AiToolCall[],
  actions: ReadonlySet<string>,
): Map<AiToolCall, string> {
  const offered = calls.filter(({ name }) => actions.has(name));
  return new Map([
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
          'Только одно действие за ответ. Спросите через offer_choices, с какого начать.',
        ] as const,
    ),
  ]);
}

/** undefined: broken JSON. */
function parse(call: AiToolCall): unknown {
  try {
    return JSON.parse(call.arguments || '{}');
  } catch {
    return undefined;
  }
}

const plainAnswer = ({ text, isCut }: AiCompletion): AssistantAnswer => ({
  text:
    isCut && text.length <= ANSWER_LIMIT
      ? `${text}...\n\n${LONG}`
      : cutAnswer(text),
  choices: [],
  clarifies: false,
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
      'Инструментов больше нет. Ответь на мой вопрос словами по тому, что уже известно, и скажи, чего не хватило.',
  },
];

/**
 * To an answer given without a look at the data: a model sometimes says «записей нет» or a number out of the earlier
 * talk. Said once, then the answer is taken, so a greeting costs one more short step.
 */
const READ_FIRST =
  'Этот ответ дан без инструментов. Если в нём есть что-то о записях, клиентах, сменах, деньгах, лимитах или других данных, прочитай их инструментом сейчас, даже если они были в прошлых ответах, и ответь на мой вопрос заново. Если данные не нужны, повтори ответ слово в слово. Об этой проверке не упоминай.';

const LONG = 'Ответ длинный, это его начало. Уточните вопрос.';

const cutAnswer = (text: string) => cut(text, ANSWER_LIMIT, LONG);

/** By a line, so that a word or an id is not broken, unless one long line is most of it; `note` says that it is not all. */
function cut(text: string, limit: number, note: string): string {
  if (text.length <= limit) return text;
  const head = textStart(text, limit);
  const end = head.lastIndexOf('\n');
  return `${end > limit / 2 ? head.slice(0, end) : head}\n\n${note}`.trim();
}

function spend(spending: AssistantSpending, usage: AiUsage): void {
  spending.steps++;
  spending.inputTokens += usage.inputTokens;
  spending.outputTokens += usage.outputTokens;
  spending.cost += usage.cost;
}
