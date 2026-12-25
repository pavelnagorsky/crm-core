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
import { REQUESTS_PER_DAY } from '../constants/assistant-chat.constants.js';
import {
  AssistantAsk,
  AssistantQuestion,
} from '../interfaces/assistant-question.interface.js';
import { PressedChoice } from '../interfaces/pressed-choice.interface.js';
import { AssistantActionsService } from './assistant-actions.service.js';
import { AssistantContextService } from './assistant-context.service.js';
import { AssistantQueueService } from './assistant-queue.service.js';
import { AssistantReadyQuestionsService } from './assistant-ready-questions.service.js';

const DAY_MS = 24 * 60 * 60_000;
/** Telegram takes a positive 32-bit number. */
const MAX_DRAFT_ID = 2 ** 31 - 1;

type PressedAsk = Extract<AssistantAsk, { kind: 'choice' | 'retry' }>;

/** The words of a button under an answer are taken in the transaction. */
interface Resolved {
  brandId: string;
  words: string | PressedAsk;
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
    const { brandId, words } = await this.resolve(user, ask);
    await this.contexts.assertOpenBrand(user, brandId, now);
    await this.assertWithinDay(user.sub);
    try {
      return await this.db.$transaction((tx) =>
        this.write(user, { brandId, externalId, words }, tx, now),
      );
    } catch (error) {
      // The same message at the same moment stumbles over either index.
      const first = await this.findAsked(user.sub, externalId);
      if (first) return first;
      if (
        isUniqueViolationOf(error, 'userId', 'AssistantRequest_active_user_key')
      )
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
    return { chosen, answer: action ? null : answer, action };
  }

  /** The question, its place in the allowance and the job: all or nothing. */
  private async write(
    user: TokenPayloadDto,
    { brandId, externalId, words }: Resolved & { externalId: string },
    tx: Prisma.TransactionClient,
    now: Date,
  ): Promise<AssistantRequest> {
    const { text, talkUntil, free } =
      typeof words === 'string'
        ? { text: words, talkUntil: null, free: false }
        : await this.press(user.sub, words, tx);
    // First of all: a second question of the person must not touch the allowance.
    const { id } = await tx.assistantRequest.create({
      data: {
        brandId,
        userId: user.sub,
        externalId,
        draftId: randomInt(1, MAX_DRAFT_ID),
        text,
        talkUntil,
      },
    });
    const scope = { brandId, feature: AiFeature.TEAM_ASSISTANT };
    const period = await this.allowance.take(user, scope, { free }, tx, now);
    await this.queue.send(id, tx);
    return tx.assistantRequest.update({ where: { id }, data: { period } });
  }

  /** A button asks about the business of its message, whatever business is chosen in the bot. */
  private async resolve(
    user: TokenPayloadDto,
    ask: AssistantAsk,
  ): Promise<Resolved> {
    switch (ask.kind) {
      case 'text':
        return { brandId: ask.brandId, words: ask.text };
      case 'invite':
        return this.ready.invite(ask);
      case 'reviewCard':
        return (await this.ready.reviewReply(user, ask.cardId)) ?? gone();
      case 'choice':
      case 'retry': {
        const earlier = await this.db.assistantRequest.findFirst({
          where: { id: ask.requestId, userId: user.sub },
          select: { brandId: true },
        });
        return earlier ? { ...earlier, words: ask } : gone();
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
    if (ask.kind === 'choice') await this.actions.dropOf(earlier.id, tx);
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

/** The button is from an old message. */
function gone(): never {
  throw new AppException(ErrorCode.AI_BUTTON_OLD, HttpStatus.GONE);
}
