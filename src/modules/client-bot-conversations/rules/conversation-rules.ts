import { ClientBotConversationStatus } from '@prisma/client';
import {
  MINUTE_MS,
  PHONE_MINUTES,
  REMIND_MINUTES,
  SILENCE_MS,
  STAFF_GRACE_MS,
} from '../constants/conversation.constants.js';
import { ConversationTimer } from '../enums/conversation-timer.enum.js';
import { ConversationChange } from '../interfaces/conversation-change.type.js';
import { ConversationState } from '../interfaces/conversation-state.type.js';
import { ConversationStep } from '../interfaces/conversation-step.interface.js';
import { WorkSchedule } from '../interfaces/work-schedule.interface.js';
import { closingTime, workingDeadline } from './working-time.js';

const { WAITING, HUMAN, CLOSED } = ClientBotConversationStatus;

/** Nobody has been told of this wait yet. */
const NEW_WAIT = { remindedAt: null, releasedAt: null } as const;

/** Until when a person leads the talk and the bot is silent; null: nobody leads it. */
export function ledUntil(
  state: ConversationState,
  schedule: WorkSchedule,
): Date | null {
  const { status, waitingSince, lastStaffAt } = state;
  if (status !== HUMAN || !lastStaffAt) return null;
  if (!waitingSince) return after(lastStaffAt, SILENCE_MS);
  const from = waitsFrom(waitingSince, lastStaffAt);
  // The bot helps while the salon is closed, unless a person has just been here.
  const closed = latest(
    after(lastStaffAt, STAFF_GRACE_MS),
    closingTime(schedule, from) ?? from,
  );
  const hour = workingDeadline(schedule, from, PHONE_MINUTES);
  return hour && hour < closed ? hour : closed;
}

export function isLed(
  state: ConversationState,
  schedule: WorkSchedule,
  now: Date,
): boolean {
  const until = ledUntil(state, schedule);
  return until !== null && now < until;
}

/** What the time does next if nobody writes. */
export function nextStep(
  state: ConversationState,
  schedule: WorkSchedule,
): ConversationStep | null {
  const { status, waitingSince, lastStaffAt, remindedAt, releasedAt } = state;
  if (status === CLOSED) return null;
  const until = ledUntil(state, schedule);
  if (!waitingSince)
    return until && { timer: ConversationTimer.CLOSE, at: until };
  const from = waitsFrom(waitingSince, lastStaffAt);
  const steps: { timer: ConversationTimer; at: Date | null }[] = [
    {
      timer: ConversationTimer.REMIND,
      at: remindedAt ? null : workingDeadline(schedule, from, REMIND_MINUTES),
    },
    // Before END_LEAD: an hour that ends the lead is told to the client.
    {
      timer: ConversationTimer.GIVE_PHONE,
      at: releasedAt ? null : workingDeadline(schedule, from, PHONE_MINUTES),
    },
    { timer: ConversationTimer.END_LEAD, at: until },
  ];
  return steps.reduce<ConversationStep | null>(
    (first, { timer, at }) =>
      at && (!first || at < first.at) ? { timer, at } : first,
    null,
  );
}

/**
 * A question that keeps the client from asking anew: its location is gone from the bot, or nobody has answered it there
 * and the client has chosen another one since.
 */
export function isStale(
  { status, locationId, releasedAt }: ConversationState,
  listedIds: readonly string[],
  chosenId: string | null,
): boolean {
  if (!locationId) return true;
  if (status !== WAITING) return false;
  return (
    !listedIds.includes(locationId) ||
    (!!releasedAt && chosenId !== null && chosenId !== locationId)
  );
}

/** The client has written something; null: nothing changes but the words. */
export function afterClientWords(
  state: ConversationState,
  schedule: WorkSchedule,
  now: Date,
): ConversationChange | null {
  if (state.status !== HUMAN) return null;
  if (!state.waitingSince && !isLed(state, schedule, now)) return closed(now);
  const wait = state.waitingSince ? null : { waitingSince: now, ...NEW_WAIT };
  if (isLed({ ...state, ...wait }, schedule, now)) return wait;
  return { ...wait, ...backToWaiting() };
}

/**
 * The client calls a person again. A wait everyone has given up on starts anew; of one that goes on the team hears again,
 * but not more often than it is reminded.
 */
export function afterClientCall(
  state: ConversationState,
  schedule: WorkSchedule,
  now: Date,
): ConversationChange | null {
  if (state.status === WAITING) {
    const { remindedAt, releasedAt } = state;
    if (releasedAt) return { waitingSince: now, ...NEW_WAIT };
    const isQuiet =
      !!remindedAt && after(remindedAt, REMIND_MINUTES * MINUTE_MS) <= now;
    return isQuiet ? { remindedAt: now } : null;
  }
  return afterClientWords(state, schedule, now);
}

export function afterStaffReply(userId: string, now: Date): ConversationChange {
  return {
    status: HUMAN,
    staffUserId: userId,
    lastStaffAt: now,
    waitingSince: null,
    ...NEW_WAIT,
  };
}

/** The answer has not reached the client; null: they are known to wait already. */
export function stillWaits(
  { status, waitingSince }: ConversationState,
  now: Date,
): ConversationChange | null {
  return status === HUMAN && !waitingSince
    ? { waitingSince: now, lastStaffAt: now, ...NEW_WAIT }
    : null;
}

/** «Подхватить»: the client still waits, the time is counted anew. */
export function afterTake(userId: string, now: Date): ConversationChange {
  return { status: HUMAN, staffUserId: userId, lastStaffAt: now, ...NEW_WAIT };
}

export function backToWaiting(): ConversationChange {
  return { status: WAITING, staffUserId: null };
}

export function closed(now: Date): ConversationChange {
  return { status: CLOSED, closedAt: now };
}

/** Somebody else answers the client now; null: the talk is free or their own. */
export function otherLeader(
  state: ConversationState,
  schedule: WorkSchedule,
  userId: string,
  now: Date,
): string | null {
  const { staffUserId } = state;
  return staffUserId !== userId && isLed(state, schedule, now)
    ? staffUserId
    : null;
}

/** Whoever has taken over an old question answers it from then on. */
function waitsFrom(waitingSince: Date, lastStaffAt: Date | null): Date {
  return lastStaffAt ? latest(waitingSince, lastStaffAt) : waitingSince;
}

function after(date: Date, ms: number): Date {
  return new Date(date.getTime() + ms);
}

function latest(a: Date, b: Date): Date {
  return a > b ? a : b;
}
