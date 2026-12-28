import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * The clock of an operation. A history import (crm-frontend docs/demo-seeding-plan.md, 4.0) runs the usual commands in
 * the past, so an operation asks `actionNow()` when it happens instead of `new Date()`.
 *
 * Real time stays `new Date()`: tokens, locks, queues, crons, anything cached and any summary «as of today». A value
 * cached on the clock of June would be served to everyone.
 */
interface ActionClock {
  at: number;
  startedAt: number;
}

const clocks = new AsyncLocalStorage<ActionClock>();

/** When the current operation happens: now, or the moment given to `runAt`. */
export function actionNow(): Date {
  const clock = clocks.getStore();
  // The clock goes on: two steps of one operation keep their order.
  return clock
    ? new Date(clock.at + (Date.now() - clock.startedAt))
    : new Date();
}

/** Runs `work`, with everything it awaits, as if it happened at `at`. */
export function runAt<T>(at: Date, work: () => T): T {
  return clocks.run({ at: at.getTime(), startedAt: Date.now() }, work);
}

/** True inside `runAt`: what happens now belongs to a history import. */
export function isInHistory(): boolean {
  return clocks.getStore() !== undefined;
}
