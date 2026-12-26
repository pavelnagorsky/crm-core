import { SendAnswer } from '../interfaces/send-answer.type.js';
import { SendStatuses } from '../interfaces/send-statuses.interface.js';

/** Null: not an answer we know. */
export function readSendAnswer<S extends SendStatuses>(
  body: unknown,
  statuses: S,
): SendAnswer<S> | null {
  if (typeof body !== 'object' || body === null) return null;
  const { status, messageId, after } = body as Record<string, unknown>;
  if (status === statuses.SENT)
    return Number.isInteger(messageId)
      ? { status: statuses.SENT, messageId: messageId as number }
      : null;
  if (status === statuses.RETRY)
    return typeof after === 'number' && Number.isFinite(after)
      ? { status: statuses.RETRY, after }
      : null;
  return Object.values(statuses).includes(status)
    ? ({ status } as SendAnswer<S>)
    : null;
}
