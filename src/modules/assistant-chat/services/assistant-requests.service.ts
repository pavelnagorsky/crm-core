import { Injectable, Logger } from '@nestjs/common';
import {
  AiFeature,
  AssistantAction,
  AssistantActionStatus,
  AssistantRequest,
  AssistantRequestStatus,
  Prisma,
} from '@prisma/client';
import { subDays, subHours, subMinutes, subSeconds } from 'date-fns';
import { DatabaseService } from '../../../database/database.service.js';
import { AiAllowanceService } from '../../ai-allowance/services/ai-allowance.service.js';
import {
  HISTORY_HOURS,
  HISTORY_REQUESTS,
  LOST_PER_RUN,
  QUEUED_LOST_AFTER_SECONDS,
  RUNNING_LOST_AFTER_SECONDS,
  TEXT_RETENTION_DAYS,
  WAITS_FOR_MINUTES,
} from '../constants/assistant-chat.constants.js';
import { withTransactionRetry } from '../../../shared/database/transactions/transaction-retry.js';
import { AssistantWaitingKind } from '../enums/assistant-waiting-kind.enum.js';
import { AiRunCost } from '../../ai-model/interfaces/ai-run-cost.interface.js';
import { AssistantOutcome } from '../interfaces/assistant-outcome.type.js';
import { AssistantWaiting } from '../interfaces/assistant-waiting.interface.js';
import { asksMore } from '../rules/asks-more.js';
import { asksBack } from '../rules/asks-back.js';
import { AssistantTelegramService } from '../telegram/assistant-telegram.service.js';
import { AssistantActionsService } from './assistant-actions.service.js';

const { QUEUED, RUNNING, STOPPING, DONE, STOPPED, FAILED, REPLACED } =
  AssistantRequestStatus;

type Asked = Pick<
  AssistantRequest,
  'userId' | 'brandId' | 'createdAt' | 'talkUntil'
>;
type Said = AssistantRequest & { action: AssistantAction | null };

interface Ending {
  outcome: AssistantOutcome;
  /** Ended only from these: a late end is lost. */
  from: AssistantRequestStatus[];
  spent?: AiRunCost;
}

/** The life of a question after it is asked: taken by the worker, answered, stopped or lost. */
@Injectable()
export class AssistantRequestsService {
  private readonly logger = new Logger(AssistantRequestsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly allowance: AiAllowanceService,
    private readonly actions: AssistantActionsService,
    private readonly telegram: AssistantTelegramService,
  ) {}

  find(id: string): Promise<AssistantRequest | null> {
    return this.db.assistantRequest.findUnique({ where: { id } });
  }

  /** What the last answer waits for; null: there is none, or it was long ago. */
  async waiting(
    userId: string,
    now = new Date(),
  ): Promise<AssistantWaiting | null> {
    const last = await this.db.assistantRequest.findFirst({
      // One that ended without an answer hides nothing: the card before it still waits.
      where: { userId, status: { in: [QUEUED, RUNNING, DONE] } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: { action: true },
    });
    if (!last) return null;
    const {
      brandId,
      status,
      createdAt,
      finishedAt,
      answer,
      choices,
      clarifies,
      action,
    } = last;
    const waits = async (
      kind: AssistantWaitingKind | null,
      actionId: string | null = null,
    ) => ({
      kind,
      brandId,
      actionId,
      openedSince: await this.telegram.openedSince(
        userId,
        finishedAt ?? createdAt,
      ),
    });
    if (status !== DONE) return waits(AssistantWaitingKind.ANSWERING);
    if (!finishedAt || finishedAt < subMinutes(now, WAITS_FOR_MINUTES))
      return null;
    if (action)
      return action.status === AssistantActionStatus.WAITING
        ? waits(AssistantWaitingKind.PRESS, action.id)
        : null;
    return clarifies ||
      asksBack(answer ?? '') ||
      // «покажи остальных» is about the list that is not over.
      choices.some(asksMore)
      ? waits(AssistantWaitingKind.WORDS)
      : waits(null);
  }

  /**
   * The words answer the question the AI has just asked, so they are free, once. Not when the person has opened a screen
   * since: then they are about it.
   */
  async takeFreeWords(
    userId: string,
    brandId: string,
    tx: Prisma.TransactionClient,
    now: Date,
  ): Promise<boolean> {
    const last = await tx.assistantRequest.findFirst({
      where: { userId, status: DONE },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true, brandId: true, finishedAt: true, nextIsFree: true },
    });
    if (
      !last?.nextIsFree ||
      last.brandId !== brandId ||
      !last.finishedAt ||
      last.finishedAt < subMinutes(now, WAITS_FOR_MINUTES) ||
      (await this.telegram.openedSince(userId, last.finishedAt, tx))
    )
      return false;
    const { count } = await tx.assistantRequest.updateMany({
      where: { id: last.id, nextIsFree: true },
      data: { nextIsFree: false },
    });
    return count > 0;
  }

  /** For the worker; null: stopped or closed meanwhile. */
  async take(id: string): Promise<AssistantRequest | null> {
    const { count } = await this.db.assistantRequest.updateMany({
      where: { id, status: QUEUED },
      data: { status: RUNNING, startedAt: new Date() },
    });
    return count ? this.find(id) : null;
  }

  /** The person pressed «stop», or somebody has already ended the request. */
  async shouldStop(id: string): Promise<boolean> {
    const row = await this.db.assistantRequest.findUnique({
      where: { id },
      select: { status: true },
    });
    return row?.status !== RUNNING;
  }

  /** Repeated safely: a finished request stays as it is. Without `draftId`: whatever is being answered. */
  async stop(userId: string, draftId?: number): Promise<void> {
    // Once more when a new text of the person has just taken the place of the found one.
    for (let attempt = 0; attempt < 2; attempt++) {
      const request = await this.db.assistantRequest.findFirst({
        where: { userId, draftId, status: { in: [QUEUED, RUNNING] } },
      });
      if (!request) return;
      const neverRan = await this.end(request.id, {
        outcome: { status: STOPPED },
        from: [QUEUED],
      });
      if (neverRan) return;
      const { count } = await this.db.assistantRequest.updateMany({
        where: { id: request.id, status: RUNNING },
        data: { status: STOPPING },
      });
      if (count) return;
    }
  }

  /** The worker is done. False: somebody has ended the request already, a late answer is lost. */
  async finish(
    id: string,
    outcome: AssistantOutcome,
    spent: AiRunCost,
  ): Promise<boolean> {
    if (await this.end(id, { outcome, from: [RUNNING, STOPPING], spent }))
      return true;
    // The answer is not needed any more, but it was paid for.
    await this.db.assistantRequest.updateMany({
      where: { id, status: { in: [REPLACED, STOPPED] } },
      data: spent,
    });
    return false;
  }

  /**
   * The person wrote more before the answer: the request ends without a word in the chat, the next one takes its words,
   * its growing message and its place in the allowance. Null: nothing to join. One the person has stopped is not waited
   * for; one about another business is another talk, so the chat tells that it is stopped.
   */
  async replace(
    userId: string,
    brandId: string,
    tx: Prisma.TransactionClient,
  ): Promise<AssistantRequest | null> {
    const finishedAt = new Date();
    await tx.assistantRequest.updateMany({
      where: { userId, status: STOPPING },
      data: { status: REPLACED, finishedAt },
    });
    const active = { userId, status: { in: [QUEUED, RUNNING] } };
    const [other] = await tx.assistantRequest.updateManyAndReturn({
      where: { ...active, brandId: { not: brandId } },
      data: { status: STOPPED, finishedAt },
    });
    if (other) {
      // It has never run: its place goes back.
      if (other.period && !other.startedAt) {
        await tx.assistantRequest.updateMany({
          where: { id: other.id },
          data: { period: null },
        });
        await this.allowance.release(
          { brandId: other.brandId, feature: AiFeature.TEAM_ASSISTANT },
          other.period,
          tx,
        );
      }
      const recipient = await this.telegram.writer(userId, tx);
      if (recipient) await this.telegram.sendEnd(other, recipient, tx);
      return null;
    }
    const [replaced] = await tx.assistantRequest.updateManyAndReturn({
      where: { ...active, brandId },
      data: { status: REPLACED, finishedAt },
    });
    if (!replaced) return null;
    // The place is of the next request now: counted once for the person too.
    await tx.assistantRequest.updateMany({
      where: { id: replaced.id },
      data: { period: null },
    });
    return replaced;
  }

  /**
   * What the person and the AI said to each other before it, the oldest first. A pressed button goes on with the talk of
   * its message, so what was said between them is left out, at every button on the way back.
   */
  async history(request: Asked): Promise<Said[]> {
    const talk: Said[] = [];
    let until: Date | null = request.talkUntil ?? request.createdAt;
    while (until && talk.length < HISTORY_REQUESTS) {
      const rows = await this.saidBefore(
        request,
        until,
        HISTORY_REQUESTS - talk.length,
      );
      const pressed = rows.findIndex(({ talkUntil }) => talkUntil !== null);
      talk.push(...(pressed < 0 ? rows : rows.slice(0, pressed + 1)));
      until = rows[pressed]?.talkUntil ?? null;
    }
    return talk.reverse();
  }

  /** The newest first. */
  private saidBefore(
    { userId, brandId }: Asked,
    until: Date,
    take: number,
  ): Promise<Said[]> {
    return this.db.assistantRequest.findMany({
      where: {
        userId,
        brandId,
        status: DONE,
        createdAt: {
          gte: subHours(until, HISTORY_HOURS),
          lte: until,
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      include: { action: true },
    });
  }

  /** A worker that stopped in the middle leaves its request; the person gets an apology and the request back. */
  async closeLost(now = new Date()): Promise<number> {
    const lost = await this.db.assistantRequest.findMany({
      where: {
        OR: [
          {
            status: { in: [RUNNING, STOPPING] },
            startedAt: { lt: subSeconds(now, RUNNING_LOST_AFTER_SECONDS) },
          },
          {
            status: QUEUED,
            createdAt: { lt: subSeconds(now, QUEUED_LOST_AFTER_SECONDS) },
          },
        ],
      },
      select: { id: true, status: true },
      orderBy: { createdAt: 'asc' },
      take: LOST_PER_RUN,
    });
    let closed = 0;
    for (const { id, status } of lost)
      try {
        const outcome: AssistantOutcome =
          status === STOPPING
            ? { status: STOPPED }
            : { status: FAILED, errorCode: 'LOST' };
        if (await this.end(id, { outcome, from: [status] })) closed++;
      } catch (error) {
        // The others go on.
        this.logger.error(
          `lost assistant request is not closed: requestId=${id} error=${String(error)}`,
        );
      }
    return closed;
  }

  async eraseOldTexts(now = new Date()): Promise<number> {
    const before = subDays(now, TEXT_RETENTION_DAYS);
    await this.actions.eraseOld(before);
    const { count } = await this.db.assistantRequest.updateMany({
      where: { createdAt: { lt: before }, text: { not: null } },
      data: {
        text: null,
        answer: null,
        choices: [],
        records: Prisma.DbNull,
        link: Prisma.DbNull,
      },
    });
    return count;
  }

  /**
   * Writes the end once, with the offered action and the message for the chat. A request that gave nothing goes back to
   * the allowance; one that was free leaves its place to the next try.
   */
  private async end(
    id: string,
    { outcome, from, spent }: Ending,
  ): Promise<boolean> {
    const request = await this.find(id);
    if (!request) return false;
    const { brandId, period } = request;
    const answer = outcome.status === DONE ? outcome.answer : null;
    const gaveNothing =
      outcome.status === FAILED ||
      (outcome.status === STOPPED && from.includes(QUEUED)) ||
      !!answer?.isFree;
    // Free once: the answer to a free one is counted, or a talk of questions would never be.
    const nextIsFree = gaveNothing
      ? period === null
      : !!answer?.clarifies && period !== null;
    const recipient = await this.telegram.recipient(request.userId);
    const write = async (tx: Prisma.TransactionClient) => {
      const { count } = await tx.assistantRequest.updateMany({
        where: { id, status: { in: from } },
        data: {
          status: outcome.status,
          finishedAt: new Date(),
          nextIsFree,
          ...(gaveNothing && { period: null }),
          ...(answer && {
            answer: answer.text,
            choices: answer.choices,
            clarifies: answer.clarifies,
            records: asJson(answer.records),
            link: asJson(answer.link),
          }),
          ...(outcome.status === FAILED && { errorCode: outcome.errorCode }),
          ...spent,
        },
      });
      if (!count) return false;
      if (answer?.action) await this.actions.offer(request, answer.action, tx);
      if (gaveNothing && period)
        await this.allowance.release(
          { brandId, feature: AiFeature.TEAM_ASSISTANT },
          period,
          tx,
        );
      if (recipient) await this.telegram.sendEnd(request, recipient, tx);
      return true;
    };
    return withTransactionRetry('assistant answer', () =>
      this.db.$transaction(write),
    );
  }
}

const asJson = (value: object | undefined) =>
  value && (value as unknown as Prisma.InputJsonObject);
