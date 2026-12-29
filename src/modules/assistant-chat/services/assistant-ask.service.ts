import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  AiFeature,
  AssistantRequest,
  AssistantRequestStatus,
  Prisma,
} from '@prisma/client';
import { randomInt } from 'node:crypto';
import { DatabaseService } from '../../../database/database.service.js';
import { isUniqueViolationOf } from '../../../shared/database/errors/unique-violation.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import type { SlidingWindowStore } from '../../../shared/rate-limit/interfaces/sliding-window-store.interface.js';
import { SLIDING_WINDOW_STORE } from '../../../shared/rate-limit/sliding-window-store.token.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AiAllowanceService } from '../../ai-allowance/services/ai-allowance.service.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { withTransactionRetry } from '../../../shared/database/transactions/transaction-retry.js';
import { textStart } from '../../../shared/utils/text-start.js';
import {
  JOINED_LIMIT,
  REQUESTS_PER_DAY,
} from '../constants/assistant-chat.constants.js';
import {
  AssistantAsk,
  AssistantQuestion,
} from '../interfaces/assistant-question.interface.js';
import { PressedChoice } from '../interfaces/pressed-choice.interface.js';
import { answerExtras } from '../rules/answer-extras.js';
import { AssistantActionsService } from './assistant-actions.service.js';
import { AssistantContextService } from './assistant-context.service.js';
import { AssistantQueueService } from './assistant-queue.service.js';
import { AssistantRequestsService } from './assistant-requests.service.js';
import { AssistantReadyQuestionsService } from './assistant-ready-questions.service.js';

const DAY_MS = 24 * 60 * 60_000;
/** Telegram takes a positive 32-bit number. */
const MAX_DRAFT_ID = 2 ** 31 - 1;

type PressedAsk = Extract<AssistantAsk, { kind: 'choice' | 'retry' }>;

/** The question to be written and the one it continues. */
interface Said {
  text: string;
  talkUntil: Date | null;
  free: boolean;
  replaced: AssistantRequest | null;
}

/** The words of a button under an answer are taken in the transaction. */
interface Resolved {
  brandId: string;
  words: string | PressedAsk;
  /** By the person: during an answer they join it. A button waits its turn. */
  isTyped: boolean;
}

/** Takes a question: who asks, its words, its place in the allowance, the job. */
@Injectable()
export class AssistantAskService {
  constructor(
    private readonly db: DatabaseService,
    private readonly contexts: AssistantContextService,
    private readonly allowance: AiAllowanceService,
    private readonly ready: AssistantReadyQuestionsService,
    private readonly actions: AssistantActionsService,
    private readonly requests: AssistantRequestsService,
    private readonly queue: AssistantQueueService,
    @Inject(SLIDING_WINDOW_STORE) private readonly limits: SlidingWindowStore,
  ) {}

  async ask(
    user: TokenPayloadDto,
    question: AssistantQuestion,
    now = new Date(),
  ): Promise<AssistantRequest> {
    const { externalId, ask } = question;
    const repeated = await this.findAsked(user.sub, externalId);
    if (repeated) return repeated;
    // Read before the transaction: only a button under an answer changes the request it is under.
    const resolved = await this.resolve(user, ask);
    const { brandId } = resolved;
    await this.contexts.assertOpenBrand(user, brandId, now);
    await this.assertWithinDay(user.sub);
    const write = () =>
      withTransactionRetry('assistant question', () =>
        this.db.$transaction((tx) =>
          this.write(user, { ...resolved, externalId }, tx, now),
        ),
      );
    try {
      return await write().catch((error: unknown) => {
        // Two texts at the same moment: the second one now sees the first and joins it.
        if (resolved.isTyped && isActiveTaken(error)) return write();
        throw error;
      });
    } catch (error) {
      // The same message at the same moment stumbles over either index.
      const first = await this.findAsked(user.sub, externalId);
      if (first) return first;
      if (isActiveTaken(error))
        throw new AppException(ErrorCode.AI_BUSY, HttpStatus.CONFLICT);
      throw error;
    }
  }

  /** The message with the pressed button, as it is after the press. */
  async pressed(
    userId: string,
    { requestId, index }: { requestId: string; index: number },
  ): Promise<PressedChoice | null> {
    const found = await this.db.assistantRequest.findFirst({
      where: { id: requestId, userId },
      include: { action: true },
    });
    const chosen = found?.choices[index];
    if (!found || !chosen) return null;
    const { answer, action } = found;
    const { markdown, ...extras } = answerExtras(found);
    return {
      ...extras,
      chosen,
      answer: action || answer === null ? null : markdown,
      action,
    };
  }

  /** The question, its place in the allowance and the job: all or nothing. */
  private async write(
    user: TokenPayloadDto,
    { brandId, externalId, words, isTyped }: Resolved & { externalId: string },
    tx: Prisma.TransactionClient,
    now: Date,
  ): Promise<AssistantRequest> {
    const { text, talkUntil, free, replaced } =
      typeof words === 'string'
        ? isTyped
          ? await this.say(user.sub, brandId, words, tx, now)
          : { text: words, talkUntil: null, free: false, replaced: null }
        : { ...(await this.press(user.sub, words, tx)), replaced: null };
    // First of all: a second question of the person must not touch the allowance.
    const { id } = await tx.assistantRequest.create({
      data: {
        brandId,
        userId: user.sub,
        externalId,
        draftId: replaced?.draftId ?? randomInt(1, MAX_DRAFT_ID),
        text,
        talkUntil,
        period: replaced?.period,
      },
    });
    if (replaced) {
      await this.queue.send(id, tx);
      return tx.assistantRequest.findUniqueOrThrow({ where: { id } });
    }
    const scope = { brandId, feature: AiFeature.TEAM_ASSISTANT };
    const period = await this.allowance.take(user, scope, { free }, tx, now);
    await this.queue.send(id, tx);
    return tx.assistantRequest.update({ where: { id }, data: { period } });
  }

  /**
   * Words during an answer are one question with it: both get one answer. Words right after a question of the AI answer
   * it, for free as its buttons do.
   */
  private async say(
    userId: string,
    brandId: string,
    words: string,
    tx: Prisma.TransactionClient,
    now: Date,
  ): Promise<Said> {
    const active = await this.requests.replace(userId, brandId, tx);
    if (active)
      return {
        text: joined(active.text ?? '', words),
        talkUntil: active.talkUntil,
        free: active.period === null,
        replaced: active,
      };
    const free = await this.requests.takeFreeWords(userId, brandId, tx, now);
    return { text: words, talkUntil: null, free, replaced: null };
  }

  /** A button asks about the business of its message, whatever business is chosen in the bot. */
  private async resolve(
    user: TokenPayloadDto,
    ask: AssistantAsk,
  ): Promise<Resolved> {
    switch (ask.kind) {
      case 'text':
        return { brandId: ask.brandId, words: ask.text, isTyped: true };
      case 'reviewCard':
        return {
          ...((await this.ready.reviewReply(user, ask.cardId)) ?? gone()),
          isTyped: false,
        };
      case 'choice':
      case 'retry': {
        const earlier = await this.db.assistantRequest.findFirst({
          where: { id: ask.requestId, userId: user.sub },
          select: { brandId: true },
        });
        return earlier ? { ...earlier, words: ask, isTyped: false } : gone();
      }
    }
  }

  /**
   * The words of a button under an earlier request and the talk they go on with: a button stays in the chat for weeks,
   * and under its message there may be others. What the request promised for free is used up by the press.
   */
  private async press(
    userId: string,
    ask: PressedAsk,
    tx: Prisma.TransactionClient,
  ): Promise<{ text: string; talkUntil: Date; free: boolean }> {
    const earlier = await tx.assistantRequest.findFirst({
      where: { id: ask.requestId, userId },
    });
    const text =
      ask.kind === 'choice'
        ? earlier?.choices[ask.index]
        : earlier?.status === AssistantRequestStatus.FAILED
          ? earlier.text
          : null;
    if (!earlier || !text) gone();
    if (ask.kind === 'choice') await this.actions.choose(earlier.id, text, tx);
    const { count } = await tx.assistantRequest.updateMany({
      where: { id: earlier.id, nextIsFree: true },
      data: { nextIsFree: false },
    });
    // Asked again, it goes on with the same talk.
    const talkUntil =
      (ask.kind === 'retry' && earlier.talkUntil) || earlier.createdAt;
    return { text, talkUntil, free: count > 0 };
  }

  private async assertWithinDay(userId: string): Promise<void> {
    if (
      !(await this.limits.tryAcquire(
        `ai-chat:day:${userId}`,
        REQUESTS_PER_DAY,
        DAY_MS,
      ))
    )
      throw new AppException(
        ErrorCode.AI_DAILY_LIMIT,
        HttpStatus.TOO_MANY_REQUESTS,
      );
  }

  private findAsked(
    userId: string,
    externalId: string,
  ): Promise<AssistantRequest | null> {
    return this.db.assistantRequest.findUnique({
      where: { userId_externalId: { userId, externalId } },
    });
  }
}

const isActiveTaken = (error: unknown) =>
  isUniqueViolationOf(error, 'userId', 'AssistantRequest_active_user_key');

/** The new words are kept whole. */
const joined = (earlier: string, words: string) =>
  [textStart(earlier, JOINED_LIMIT - words.length - 1), words]
    .filter(Boolean)
    .join('\n');

/** The button is from an old message. */
function gone(): never {
  throw new AppException(ErrorCode.AI_BUTTON_OLD, HttpStatus.GONE);
}
