import {
  ClientBotConversation,
  ClientBotConversationStatus,
  Prisma,
} from '@prisma/client';
import { vi } from 'vitest';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { ConversationStore } from '../services/conversation-store.service.js';
import { ConversationTimerQueue } from '../services/conversation-timer-queue.service.js';
import { WorkSchedules } from '../services/work-schedules.service.js';
import { conversation, SCHEDULE } from './fixtures.js';

/** ClientBotConversation in memory: the version check and the one open row of a chat work as in Postgres. */
export function conversationTable(rows: ClientBotConversation[] = []) {
  const asked = { ofGuests: 0 };
  const table = {
    findUnique: async ({ where }: { where: { id: string } }) =>
      copy(rows.find(({ id }) => id === where.id)),
    findFirst: async ({ where }: { where: { chatId: string } }) =>
      copy(rows.find((row) => row.chatId === where.chatId && isOpen(row))),
    findMany: async () => rows.filter(isOpen).map((row) => ({ ...row })),
    count: async () => asked.ofGuests,
    createManyAndReturn: async ({
      data: [data],
    }: {
      data: Partial<ClientBotConversation>[];
    }) => {
      if (rows.some((row) => row.chatId === data.chatId && isOpen(row)))
        return [];
      const row = conversation({
        id: `conversation-${rows.length + 1}`,
        waitingSince: null,
        ...data,
      });
      rows.push(row);
      return [{ ...row }];
    },
    updateManyAndReturn: async ({
      where: { id, version },
      data: { version: _, ...change },
    }: {
      where: { id: string; version: number };
      data: Prisma.ClientBotConversationUpdateManyMutationInput;
    }) => {
      const row = rows.find((item) => item.id === id);
      if (row?.version !== version) return [];
      Object.assign(row, change, { version: version + 1 });
      return [{ ...row }];
    },
  };
  const db = {
    clientBotConversation: table,
    clientBotChat: {
      update: vi.fn(async () => ({})),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    clientBotMessage: {
      count: vi.fn(async () => 0),
    },
    $executeRaw: vi.fn(async () => 0),
    $queryRaw: vi.fn(async () => []),
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => work(db),
  };
  const timers = { send: vi.fn(async () => undefined) };
  const cards = { refreshSource: vi.fn(async () => undefined) };
  const schedules = {
    of: vi.fn(async () => SCHEDULE),
    byLocation: vi.fn(
      async (ids: (string | null)[]) =>
        new Map(ids.map((id) => [id, SCHEDULE])),
    ),
  };
  const store = new ConversationStore(
    testDb(db),
    schedules as unknown as WorkSchedules,
    timers as unknown as ConversationTimerQueue,
    cards as unknown as TelegramCardsService,
  );
  const words = { giveBack: vi.fn(async () => true) };
  return { rows, asked, db, store, timers, cards, schedules, words };
}

function isOpen({ status }: ClientBotConversation): boolean {
  return status !== ClientBotConversationStatus.CLOSED;
}

function copy(row?: ClientBotConversation): ClientBotConversation | null {
  return row ? { ...row } : null;
}
