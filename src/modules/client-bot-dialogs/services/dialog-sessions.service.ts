import { Injectable } from '@nestjs/common';
import {
  AssistantRequestStatus,
  ClientBotDialog,
  Prisma,
} from '@prisma/client';
import { addHours, startOfMonth, subDays, subMinutes } from 'date-fns';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { withTransactionRetry } from '../../../shared/database/transactions/transaction-retry.js';
import { DatabaseService } from '../../../database/database.service.js';
import { ClientAiRefusal } from '../../ai-allowance/enums/client-ai-refusal.enum.js';
import { ClientDialogPerson } from '../../ai-allowance/interfaces/client-dialog-person.interface.js';
import { ClientAiAllowanceService } from '../../ai-allowance/services/client-ai-allowance.service.js';
import { ClientBotQuestions } from '../../client-bot/services/client-bot-questions.service.js';
import {
  DIALOG_ANSWERS,
  DIALOG_HOURS,
  DIALOG_OFF_TOPIC,
  DIALOG_RETENTION_DAYS,
  DIALOG_RUNS,
  TEST_DIALOGS,
  TEST_DIALOG_DAYS,
} from '../constants/dialog-limits.constants.js';
import {
  EMPTY_DIALOG_MINUTES,
  RETURNED_RUNS,
} from '../constants/dialog-queue.constants.js';
import { MUTED_RETURNS_PER_MONTH } from '../constants/muted-return.constants.js';
import { DialogRefusal } from '../enums/dialog-refusal.enum.js';
import { DialogOpened } from '../interfaces/dialog-opened.type.js';

type Tx = Prisma.TransactionClient;

const REFUSALS: Record<ClientAiRefusal, DialogRefusal> = {
  [ClientAiRefusal.BRAND_CLOSED]: DialogRefusal.CLOSED,
  [ClientAiRefusal.GUEST_LIMIT]: DialogRefusal.PHONE,
  [ClientAiRefusal.OFF]: DialogRefusal.BUTTONS,
  [ClientAiRefusal.OVER]: DialogRefusal.BUTTONS,
  [ClientAiRefusal.PAUSED]: DialogRefusal.BUTTONS,
};

/** An answer is being made. */
const ANSWERING = {
  status: {
    in: [
      AssistantRequestStatus.QUEUED,
      AssistantRequestStatus.RUNNING,
      AssistantRequestStatus.STOPPING,
    ],
  },
} satisfies Prisma.ClientBotRequestWhereInput;

/**
 * Dialogues, what the business pays for: 24 hours of one person. Owns ClientBotDialog. The order of locks: the chat, then
 * those of the allowance.
 */
@Injectable()
export class DialogSessions {
  constructor(
    private readonly db: DatabaseService,
    private readonly allowance: ClientAiAllowanceService,
    private readonly questions: ClientBotQuestions,
  ) {}

  /** Null: a new message has moved the question on. Counts a new dialogue before the first call of the model. */
  async open(
    chat: { id: string; brandId: string },
    answerAt: Date,
    { isTest, ...person }: ClientDialogPerson & { isTest: boolean },
    now: Date,
  ): Promise<DialogOpened> {
    return this.within('open', async (tx) => {
      if (!(await this.questions.isCurrent(chat.id, answerAt, tx))) return null;

      const live = await this.live(chat.id, now, tx);
      const taken = live
        ? await this.goOn(live, chat.brandId, now, tx)
        : isTest
          ? await this.openTest(chat, now, tx)
          : await this.openCounted(chat, person, now, tx);
      if ('refusal' in taken) return taken;
      await this.questions.hold(chat.id, tx);
      const request = await tx.clientBotRequest.create({
        data: {
          chatId: chat.id,
          dialogId: taken.dialog.id,
          status: AssistantRequestStatus.RUNNING,
          startedAt: now,
        },
      });
      return { ...taken, request };
    });
  }

  /** An answer was given. */
  async noteAnswer(id: string, isOffTopic: boolean, tx: Tx): Promise<void> {
    await tx.clientBotDialog.update({
      where: { id },
      data: {
        answers: { increment: 1 },
        offTopic: isOffTopic ? { increment: 1 } : 0,
      },
    });
  }

  /** The first question failed: nobody pays for it, and the next one opens a new dialogue. */
  async giveBackEmpty(id: string, tx: Tx, now = new Date()): Promise<void> {
    await this.giveBack({ id, answers: 0 }, { returnedAt: now }, tx);
  }

  /** Dialogues whose question was stopped and answered by somebody else. */
  async giveBackLeft(now = new Date()): Promise<void> {
    const left = await this.db.clientBotDialog.findMany({
      where: {
        answers: 0,
        returnedAt: null,
        startedAt: {
          gt: subDays(now, 2),
          lt: subMinutes(now, EMPTY_DIALOG_MINUTES),
        },
        requests: { none: ANSWERING },
      },
      select: {
        id: true,
        chatId: true,
        _count: { select: { requests: true } },
      },
    });
    // Many stopped answers were made and paid for.
    for (const { id, chatId, _count } of left)
      if (_count.requests < RETURNED_RUNS)
        await this.within('give back', async (tx) => {
          await this.questions.lock(chatId, tx);
          const isBusy = await tx.clientBotRequest.count({
            where: { dialogId: id, ...ANSWERING },
          });
          if (!isBusy) await this.giveBackEmpty(id, tx, now);
        });
  }

  /** The person was muted `at`: the dialogue before it is returned once a person, a few a month, unless it gave a booking. */
  async giveBackMuted(
    brandId: string,
    chatId: string,
    at: Date,
    now = new Date(),
  ): Promise<void> {
    await this.within('give back muted', async (tx) => {
      await AdvisoryLock.xact(tx, 'client-bot-muted', brandId);
      const last = await tx.clientBotDialog.findFirst({
        where: {
          chatId,
          returnedAt: null,
          period: { not: null },
          startedAt: { lte: at },
        },
        orderBy: { startedAt: 'desc' },
      });
      if (!last || last.bookedAt) return;
      const inThisChat = await tx.clientBotDialog.count({
        where: { chatId, isMutedBack: true },
      });
      const inThisMonth = await tx.clientBotDialog.count({
        where: {
          isMutedBack: true,
          returnedAt: { gte: startOfMonth(now) },
          chat: { bot: { brandId } },
        },
      });
      if (inThisChat || inThisMonth >= MUTED_RETURNS_PER_MONTH) return;
      await this.giveBack(
        { id: last.id },
        { returnedAt: now, isMutedBack: true },
        tx,
      );
    });
  }

  /** Nobody asks for so old ones; their requests go with them. */
  async deleteOld(now = new Date()): Promise<number> {
    const { count } = await this.db.clientBotDialog.deleteMany({
      where: { startedAt: { lt: subDays(now, DIALOG_RETENTION_DAYS) } },
    });
    return count;
  }

  private async giveBack(
    where: Prisma.ClientBotDialogWhereInput,
    data: { returnedAt: Date; isMutedBack?: true },
    tx: Tx,
  ): Promise<void> {
    const [given] = await tx.clientBotDialog.updateManyAndReturn({
      where: { ...where, returnedAt: null },
      data,
      include: { chat: { select: { bot: { select: { brandId: true } } } } },
    });
    if (given?.period)
      await this.allowance.returnDialog(
        given.chat.bot.brandId,
        {
          period: given.period,
          isGuest: given.isGuest,
          startedAt: given.startedAt,
        },
        tx,
      );
  }

  async noteBooked(chatId: string, now = new Date()): Promise<void> {
    const dialog = await this.live(chatId, now);
    if (dialog)
      await this.db.clientBotDialog.updateMany({
        where: { id: dialog.id, bookedAt: null },
        data: { bookedAt: now },
      });
  }

  async live(
    chatId: string,
    now: Date,
    db: Tx = this.db,
  ): Promise<ClientBotDialog | null> {
    return db.clientBotDialog.findFirst({
      where: { chatId, returnedAt: null, endsAt: { gt: now } },
      orderBy: { startedAt: 'desc' },
    });
  }

  private within<T>(name: string, run: (tx: Tx) => Promise<T>): Promise<T> {
    return withTransactionRetry(`client dialog ${name}`, () =>
      this.db.$transaction(run),
    );
  }

  /** Neither the term nor the limits stop a dialogue that was counted. */
  private async goOn(
    dialog: ClientBotDialog,
    brandId: string,
    now: Date,
    tx: Tx,
  ): Promise<{ dialog: ClientBotDialog } | { refusal: DialogRefusal }> {
    const runs = await tx.clientBotRequest.count({
      where: { dialogId: dialog.id },
    });
    if (
      dialog.answers >= DIALOG_ANSWERS ||
      dialog.offTopic >= DIALOG_OFF_TOPIC ||
      runs >= DIALOG_RUNS
    )
      return { refusal: DialogRefusal.BUTTONS };
    const stop = dialog.isTest
      ? await this.allowance.testStop(brandId, tx, now)
      : await this.allowance.dialogStop(brandId, tx, now);
    return stop ? { refusal: REFUSALS[stop] } : { dialog };
  }

  private async openCounted(
    chat: { id: string; brandId: string },
    person: ClientDialogPerson,
    now: Date,
    tx: Tx,
  ) {
    const { period, refusal } = await this.allowance.takeDialog(
      chat.brandId,
      person,
      tx,
      now,
    );
    if (refusal) return { refusal: REFUSALS[refusal] };
    return {
      dialog: await tx.clientBotDialog.create({
        data: { ...newDialog(chat.id, now), period, isGuest: person.isGuest },
      }),
    };
  }

  /** The salon tries its bot: its own limit, nothing is counted. */
  private async openTest(
    chat: { id: string; brandId: string },
    now: Date,
    tx: Tx,
  ) {
    const stop = await this.allowance.testStop(chat.brandId, tx, now);
    if (stop) return { refusal: REFUSALS[stop] };
    const recent = await tx.clientBotDialog.count({
      where: {
        isTest: true,
        returnedAt: null,
        chat: { bot: { brandId: chat.brandId } },
        startedAt: { gt: subDays(now, TEST_DIALOG_DAYS) },
      },
    });
    if (recent >= TEST_DIALOGS) return { refusal: DialogRefusal.BUTTONS };
    return {
      dialog: await tx.clientBotDialog.create({
        data: { ...newDialog(chat.id, now), isTest: true },
      }),
    };
  }
}

function newDialog(chatId: string, now: Date) {
  return { chatId, startedAt: now, endsAt: addHours(now, DIALOG_HOURS) };
}
