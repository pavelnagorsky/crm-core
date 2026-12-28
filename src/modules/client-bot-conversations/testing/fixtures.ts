import {
  ClientBotConversation,
  ClientBotConversationStatus,
} from '@prisma/client';
import { step } from '../../client-bot-booking/testing/fixtures.js';
import { ClientBotChatWithBot } from '../../client-bot/interfaces/client-bot-chat-with-bot.type.js';
import { WorkSchedule } from '../interfaces/work-schedule.interface.js';

/** Wednesday, 30 December 2026, 12:00 in Minsk. */
export const NOON = new Date('2026-12-30T09:00:00Z');

/** 10:00-20:00 on weekdays, 11:00-16:00 on Saturday, Sunday off, Minsk. */
export const SCHEDULE: WorkSchedule = {
  hours: {
    week: [
      ...[1, 2, 3, 4, 5].map((weekday) => ({
        weekday,
        openMinute: 600,
        closeMinute: 1200,
      })),
      { weekday: 6, openMinute: 660, closeMinute: 960 },
    ],
    overrides: [],
  },
  timezone: 'Europe/Minsk',
};

export function after(minutes: number, since = NOON): Date {
  return new Date(since.getTime() + minutes * 60_000);
}

export function conversation(
  over: Partial<ClientBotConversation> = {},
): ClientBotConversation {
  return {
    id: 'conversation',
    chatId: 'chat',
    locationId: 'loc',
    status: ClientBotConversationStatus.WAITING,
    staffUserId: null,
    waitingSince: NOON,
    lastStaffAt: null,
    remindedAt: null,
    releasedAt: null,
    version: 0,
    createdAt: NOON,
    closedAt: null,
    ...over,
  };
}

/** Maria has answered at noon and leads the talk. */
export function led(
  over: Partial<ClientBotConversation> = {},
): ClientBotConversation {
  return conversation({
    status: ClientBotConversationStatus.HUMAN,
    staffUserId: 'maria',
    lastStaffAt: NOON,
    waitingSince: null,
    ...over,
  });
}

export function chat(
  over: Partial<ClientBotChatWithBot> = {},
): ClientBotChatWithBot {
  return {
    ...step().chat,
    mutedAt: null,
    blockedAt: null,
    asksAdminAt: null,
    answerAt: null,
    ...over,
  };
}
