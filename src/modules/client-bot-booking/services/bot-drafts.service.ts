import { Injectable } from '@nestjs/common';
import { ClientBotDraft, ClientBotDraftStatus, Prisma } from '@prisma/client';
import { subDays } from 'date-fns';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { DatabaseService } from '../../../database/database.service.js';
import { DRAFT_TTL_MS } from '../constants/client-bot-booking.constants.js';
import { DraftContent } from '../interfaces/draft-content.interface.js';

const LIVE = [ClientBotDraftStatus.READY, ClientBotDraftStatus.CONFIRMING];

/** Rows of drafts. A chat has one live draft: a new one puts out the previous. */
@Injectable()
export class BotDrafts {
  constructor(private readonly db: DatabaseService) {}

  create(
    chatId: string,
    draft: {
      locationId: string;
      content: DraftContent;
      total: string | null;
    },
    now = new Date(),
  ): Promise<ClientBotDraft> {
    return this.db.$transaction(async () => {
      // One being confirmed right now is not touched: it is about to become a booking.
      await this.db.clientBotDraft.updateMany({
        where: { chatId, status: ClientBotDraftStatus.READY },
        data: { status: ClientBotDraftStatus.DROPPED },
      });
      return this.db.clientBotDraft.create({
        data: {
          chatId,
          locationId: draft.locationId,
          request: draft.content as unknown as Prisma.InputJsonObject,
          total: draft.total,
          expiresAt: new Date(now.getTime() + DRAFT_TTL_MS),
        },
      });
    });
  }

  /** Null: old, put out, or of another chat. */
  findLive(
    chatId: string,
    id: string,
    now = new Date(),
  ): Promise<ClientBotDraft | null> {
    return this.db.clientBotDraft.findFirst({
      where: { id, chatId, status: { in: LIVE }, expiresAt: { gt: now } },
    });
  }

  /** The one that waits for a phone or a name. */
  findLast(chatId: string, now = new Date()): Promise<ClientBotDraft | null> {
    return this.db.clientBotDraft.findFirst({
      where: {
        chatId,
        status: ClientBotDraftStatus.READY,
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async setContent(id: string, content: DraftContent): Promise<void> {
    await this.db.clientBotDraft.update({
      where: { id },
      data: { request: content as unknown as Prisma.InputJsonObject },
    });
  }

  /** False: put out meanwhile. A repeat after a crash goes on with the same key. */
  async startConfirming(id: string): Promise<boolean> {
    const { count } = await this.db.clientBotDraft.updateMany({
      where: { id, status: { in: LIVE } },
      data: { status: ClientBotDraftStatus.CONFIRMING },
    });
    return count > 0;
  }

  /** The booking a confirmed draft became; null: it did not. */
  async bookingOf(chatId: string, id: string): Promise<string | null> {
    const draft = await this.db.clientBotDraft.findFirst({
      where: { id, chatId, status: ClientBotDraftStatus.DONE },
      select: { bookingId: true },
    });
    return draft?.bookingId ?? null;
  }

  async setBooked(id: string, bookingId: string): Promise<void> {
    requireTransaction();
    await this.db.clientBotDraft.update({
      where: { id },
      data: { status: ClientBotDraftStatus.DONE, bookingId },
    });
  }

  /** The booking said no: another card takes its place. False: a parallel press has dealt with it. */
  async drop(id: string): Promise<boolean> {
    const { count } = await this.db.clientBotDraft.updateMany({
      where: { id, status: { in: LIVE } },
      data: { status: ClientBotDraftStatus.DROPPED },
    });
    return count > 0;
  }

  async dropAll(chatId: string): Promise<void> {
    await this.db.clientBotDraft.updateMany({
      where: { chatId, status: ClientBotDraftStatus.READY },
      data: { status: ClientBotDraftStatus.DROPPED },
    });
  }

  async deleteOld(now = new Date()): Promise<number> {
    const { count } = await this.db.clientBotDraft.deleteMany({
      where: { createdAt: { lt: subDays(now, 7) } },
    });
    return count;
  }
}
