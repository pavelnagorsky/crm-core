import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  AssistantAction,
  AssistantActionStatus,
  AssistantRequest,
  Prisma,
} from '@prisma/client';
import { addMinutes, subSeconds } from 'date-fns';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { DatabaseService } from '../../../database/database.service.js';
import { INTERNAL_ERROR } from '../../assistant-tools/constants/tool-error-messages.js';
import { ToolExecutor } from '../../assistant-tools/services/tool-executor.service.js';
import {
  ACTION_LIFETIME_MINUTES,
  ACTION_LOST_AFTER_SECONDS,
} from '../constants/assistant-chat.constants.js';
import { OfferedAction } from '../interfaces/offered-action.interface.js';
import { ACTION_LOST, actionEnd } from '../rules/action-end.js';
import { previewOf } from '../rules/action-view.js';
import { AssistantTelegramService } from '../telegram/assistant-telegram.service.js';
import { AssistantContextService } from './assistant-context.service.js';

type ActionWithRequest = AssistantAction & {
  request: Pick<AssistantRequest, 'userId' | 'brandId'>;
};

const { WAITING, RUNNING, DROPPED } = AssistantActionStatus;

/** What the AI offered to do and the presses under it. Owns AssistantAction. Every press answers the action as it is now. */
@Injectable()
export class AssistantActionsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly contexts: AssistantContextService,
    private readonly tools: ToolExecutor,
    private readonly telegram: AssistantTelegramService,
  ) {}

  /** The person decides about one action at a time: the cards that still wait lose their buttons. */
  async offer(
    { id: requestId, userId }: Pick<AssistantRequest, 'id' | 'userId'>,
    { tool, input, preview, rest }: OfferedAction,
    now = new Date(),
  ): Promise<void> {
    requireTransaction();
    const dropped = await this.db.assistantAction.updateManyAndReturn({
      where: { status: WAITING, request: { userId } },
      data: { status: DROPPED, rest: null },
      select: { requestId: true },
    });
    for (const earlier of dropped)
      await this.telegram.redrawEnd(earlier.requestId);
    // The model carries the rest over to the new card: «Дальше» stays only there.
    if (rest) {
      const carried = await this.db.assistantAction.updateManyAndReturn({
        where: { status: DROPPED, rest: { not: null }, request: { userId } },
        data: { rest: null },
        select: { requestId: true },
      });
      for (const earlier of carried)
        await this.telegram.redrawEnd(earlier.requestId);
    }
    await this.db.assistantAction.create({
      data: { requestId, tool, rest, ...offerData({ input, preview }, now) },
    });
  }

  findByRequest(requestId: string): Promise<AssistantAction | null> {
    return this.db.assistantAction.findUnique({ where: { requestId } });
  }

  /** The person asks for something else instead of it, or goes on with the rest of the request: that button is gone. */
  async choose(requestId: string, choice: string): Promise<void> {
    requireTransaction();
    await this.db.assistantAction.updateMany({
      where: { requestId, status: WAITING },
      data: { status: DROPPED },
    });
    await this.db.assistantAction.updateMany({
      where: { requestId, rest: choice },
      data: { rest: null },
    });
  }

  /**
   * Does it once: a second press and a press under an old message change nothing. Whatever fails after the start leaves
   * the action RUNNING, because it may have been done: `closeLost` ends it with words that do not ask to repeat it.
   */
  async confirm(
    userId: string,
    id: string,
    index: number,
    now = new Date(),
  ): Promise<AssistantAction> {
    const action = await this.findOwn(userId, id);
    if (!previewOf(action).confirm[index]) throw new NotFoundException();
    const { ctx } = await this.contexts.build(
      userId,
      action.request.brandId,
      now,
    );
    // Does what is stored at the moment of the start: «check» may have renewed the action meanwhile.
    const [started] = await this.db.assistantAction.updateManyAndReturn({
      where: { id, status: WAITING, expiresAt: { gt: now } },
      data: { status: RUNNING, startedAt: now },
    });
    if (!started) return this.findOwn(userId, id);
    const result = await this.tools.execute(
      started.tool,
      {
        ...(started.input as object),
        ...previewOf(started).confirm[index].input,
      },
      { ...ctx, idempotencyKey: id },
    );
    return this.db.assistantAction.update({
      where: { id },
      data: actionEnd(result),
    });
  }

  /** Also without a press, by «нет» in the chat: the card loses its buttons by itself. */
  async drop(userId: string, id: string): Promise<AssistantAction> {
    const { requestId } = await this.findOwn(userId, id);
    await this.db.$transaction(async () => {
      const { count } = await this.db.assistantAction.updateMany({
        where: { id, status: WAITING },
        data: { status: DROPPED },
      });
      if (count) await this.telegram.redrawEnd(requestId);
    });
    return this.findOwn(userId, id);
  }

  /** An old action is checked again: it gets fresh buttons or ends with the reason. A failure leaves it to the next press. */
  async check(
    userId: string,
    id: string,
    now = new Date(),
  ): Promise<AssistantAction> {
    const action = await this.findOwn(userId, id);
    if (action.status !== WAITING || action.expiresAt > now) return action;
    const { ctx } = await this.contexts.build(
      userId,
      action.request.brandId,
      now,
    );
    const checked = await this.tools.preview(action.tool, action.input, ctx);
    if ('refusal' in checked && checked.refusal.errorCode === INTERNAL_ERROR)
      throw new ServiceUnavailableException();
    await this.db.assistantAction.updateMany({
      where: { id, status: WAITING },
      data:
        'refusal' in checked
          ? actionEnd(checked.refusal)
          : offerData(checked, now),
    });
    return this.findOwn(userId, id);
  }

  /** Cut off in the middle by a restart or a failed write. */
  async closeLost(now = new Date()): Promise<number> {
    const { count } = await this.db.assistantAction.updateMany({
      where: {
        status: RUNNING,
        startedAt: { lt: subSeconds(now, ACTION_LOST_AFTER_SECONDS) },
      },
      data: ACTION_LOST,
    });
    return count;
  }

  async eraseOld(before: Date): Promise<number> {
    const { count } = await this.db.assistantAction.deleteMany({
      where: { createdAt: { lt: before } },
    });
    return count;
  }

  private async findOwn(
    userId: string,
    id: string,
  ): Promise<ActionWithRequest> {
    const action = await this.db.assistantAction.findFirst({
      where: { id, request: { userId } },
      include: { request: { select: { userId: true, brandId: true } } },
    });
    if (!action) throw new NotFoundException();
    return action;
  }
}

/** What the buttons do and until when. */
function offerData(
  { input, preview }: Pick<OfferedAction, 'input' | 'preview'>,
  now: Date,
) {
  return {
    input: input as Prisma.InputJsonObject,
    preview: preview as unknown as Prisma.InputJsonObject,
    expiresAt: addMinutes(now, ACTION_LIFETIME_MINUTES),
  };
}
