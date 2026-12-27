import { PlatformSnooze } from '@prisma/client';
import {
  NOT_RENEWING_REASONS,
  TODAY_REASONS,
  WATCH_REASONS,
} from '../constants/attention.constants.js';
import { AttentionBoard } from '../interfaces/attention-board.interface.js';
import { AttentionLine } from '../interfaces/attention-line.interface.js';
import { AttentionSignal } from '../interfaces/attention-signal.interface.js';
import { SnoozedSignal } from '../interfaces/snoozed-signal.interface.js';

const ORDER = [...TODAY_REASONS, ...WATCH_REASONS];
const urgency = ({ reason }: AttentionSignal) => ORDER.indexOf(reason);
const byDate = (a: AttentionSignal, b: AttentionSignal) =>
  a.dueAt.getTime() - b.dueAt.getTime() ||
  a.subjectId.localeCompare(b.subjectId);

/** Turns the reasons into lines: without the ones put off, one line for a business. */
export function buildAttention(
  signals: readonly AttentionSignal[],
  snoozes: readonly PlatformSnooze[],
  now: Date,
): AttentionBoard {
  const snoozed: SnoozedSignal[] = [];
  const bySubject = new Map<string, AttentionSignal[]>();
  for (const signal of signals) {
    if (
      signal.business?.profile?.notRenewingAt &&
      !NOT_RENEWING_REASONS.has(signal.reason)
    )
      continue;
    const snooze = snoozes.find(
      ({ subjectId, reason, marker, until }) =>
        subjectId === signal.subjectId &&
        reason === signal.reason &&
        marker === signal.marker &&
        until > now,
    );
    if (snooze) snoozed.push({ ...signal, until: snooze.until });
    else
      bySubject.set(signal.subjectId, [
        ...(bySubject.get(signal.subjectId) ?? []),
        signal,
      ]);
  }
  const lines = [...bySubject.values()].map((own): AttentionLine => {
    const [main, ...others] = own.sort(
      (a, b) => urgency(a) - urgency(b) || byDate(a, b),
    );
    const also = new Set(others.map(({ reason }) => reason));
    also.delete(main.reason);
    return { ...main, also: [...also] };
  });
  lines.sort(byDate);
  return {
    today: lines.filter(({ reason }) => TODAY_REASONS.includes(reason)),
    watch: lines.filter(({ reason }) => WATCH_REASONS.includes(reason)),
    snoozed: snoozed.sort((a, b) => a.until.getTime() - b.until.getTime()),
  };
}
