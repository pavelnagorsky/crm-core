import { Injectable } from '@nestjs/common';
import {
  AssistantRequestStatus,
  ClientBotRequest,
  Prisma,
} from '@prisma/client';
import { subSeconds } from 'date-fns';
import { DatabaseService } from '../../../database/database.service.js';
import { withTransactionRetry } from '../../../shared/database/transactions/transaction-retry.js';
import { AiRunCost } from '../../ai-model/interfaces/ai-run-cost.interface.js';
import { ClientBotAnswer } from '../../client-bot/interfaces/client-bot-answer.interface.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { ClientBotQuestions } from '../../client-bot/services/client-bot-questions.service.js';
import {
  DIALOG_LOST_AFTER_SECONDS,
  LOST_DIALOGS_PER_RUN,
} from '../constants/dialog-queue.constants.js';
import { DialogEnding } from '../interfaces/dialog-ending.interface.js';
import { DialogSessions } from './dialog-sessions.service.js';

const { RUNNING, STOPPING, DONE, STOPPED, FAILED } = AssistantRequestStatus;
const ACTIVE = [AssistantRequestStatus.QUEUED, RUNNING, STOPPING];

/**
 * One answer of the AI from its start to its end. Owns ClientBotRequest; a chat has one active at a time. A new message
 * stops it until `startSending`: after that it is answered next.
 */
@Injectable()
export class DialogRequests {
  constructor(
    private readonly db: DatabaseService,
    private readonly dialogs: DialogSessions,
    private readonly questions: ClientBotQuestions,
    private readonly messages: ClientBotMessages,
  ) {}

  async isBusy(chatId: string): Promise<boolean> {
    return (
      (await this.db.clientBotRequest.count({
        where: { chatId, status: { in: ACTIVE } },
      })) > 0
    );
  }

  /** The person has written more. */
  async stopRunning(
    chatId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await tx.clientBotRequest.updateMany({
      where: { chatId, status: RUNNING, sendingAt: null },
      data: { status: STOPPING },
    });
  }

  async shouldStop(id: string): Promise<boolean> {
    const row = await this.db.clientBotRequest.findUnique({
      where: { id },
      select: { status: true },
    });
    return row?.status !== RUNNING;
  }

  /** False: a newer message has stopped it, or somebody of the salon has answered, so nothing is sent. */
  async startSending(
    { id, chatId }: ClientBotRequest,
    until: Date,
  ): Promise<boolean> {
    return withTransactionRetry('client dialog sending', () =>
      this.db.$transaction(async (tx) => {
        if (!(await this.questions.mayAnswer(chatId, until, tx))) return false;
        const { count } = await tx.clientBotRequest.updateMany({
          where: { id, status: RUNNING, sendingAt: null },
          data: { sendingAt: new Date() },
        });
        return count > 0;
      }),
    );
  }

  /** The person has the answer. `until`: the last of the words it is to. */
  async finish(
    { id, chatId, dialogId }: ClientBotRequest,
    { isOffTopic = false, isHeld = false }: Partial<DialogEnding>,
    until: Date,
    cost?: AiRunCost,
  ): Promise<void> {
    await withTransactionRetry('client dialog finish', () =>
      this.db.$transaction(async (tx) => {
        if (!(await this.close(id, [RUNNING], { status: DONE, ...cost }, tx)))
          return;
        await this.dialogs.noteAnswer(dialogId, isOffTopic, tx);
        if (!isHeld) await this.questions.settle(chatId, until, tx);
      }),
    );
  }

  /** Nothing is said: somebody else speaks now, or a newer message is answered instead. */
  async leave(id: string, cost?: AiRunCost): Promise<void> {
    const data = { status: STOPPED, ...cost };
    await this.close(id, [RUNNING, STOPPING], data, this.db);
  }

  /**
   * The person hears the apology with the end of it, null: they have heard enough. Nobody pays for a dialogue without
   * answers.
   */
  async fail(
    { id, chatId, dialogId, createdAt }: ClientBotRequest,
    errorCode: string,
    apology: ClientBotAnswer | null,
    { until = createdAt, cost }: { until?: Date; cost?: AiRunCost } = {},
  ): Promise<void> {
    const draft = apology && (await this.messages.draftOf(chatId, apology));
    const failed = await withTransactionRetry('client dialog fail', () =>
      this.db.$transaction(async (tx) => {
        if (!(await this.questions.mayAnswer(chatId, until, tx))) return null;
        const data = { status: FAILED, errorCode, ...cost };
        if (!(await this.close(id, [RUNNING], data, tx))) return null;
        await this.dialogs.giveBackEmpty(dialogId, tx);
        await this.questions.settle(chatId, until, tx);
        return {
          messageId: draft && (await this.messages.queue(draft, tx)),
        };
      }),
    );
    // It was being stopped for a newer message, or the question is answered without it.
    if (!failed) return this.leave(id, cost);
    if (failed.messageId) await this.messages.deliver(failed.messageId);
  }

  /** Those of a worker that has died. */
  lost(now = new Date()): Promise<ClientBotRequest[]> {
    return this.db.clientBotRequest.findMany({
      where: {
        status: { in: ACTIVE },
        createdAt: { lt: subSeconds(now, DIALOG_LOST_AFTER_SECONDS) },
      },
      orderBy: { createdAt: 'asc' },
      take: LOST_DIALOGS_PER_RUN,
    });
  }

  private async close(
    id: string,
    from: AssistantRequestStatus[],
    data: Prisma.ClientBotRequestUpdateManyMutationInput,
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    const { count } = await tx.clientBotRequest.updateMany({
      where: { id, status: { in: from } },
      data: { ...data, finishedAt: new Date() },
    });
    return count > 0;
  }
}
