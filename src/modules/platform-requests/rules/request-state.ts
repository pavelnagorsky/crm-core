import {
  PlatformRequestEvent,
  PlatformRequestEventKind,
  PlatformRequestStatus,
} from '@prisma/client';
import { RequestState } from '../interfaces/request-state.interface.js';

/** The administrator changed the status by hand. */
export function stateByStatus(
  status: PlatformRequestStatus,
  current: RequestState & { createdAt: Date },
  now: Date,
): RequestState {
  switch (status) {
    case PlatformRequestStatus.NEW:
      return {
        status,
        waitingSince: current.waitingSince ?? current.createdAt,
        resolvedAt: null,
      };
    case PlatformRequestStatus.IN_PROGRESS:
      return {
        status,
        waitingSince: current.waitingSince ?? now,
        resolvedAt: null,
      };
    case PlatformRequestStatus.RESOLVED:
      return {
        status,
        waitingSince: null,
        resolvedAt: current.resolvedAt ?? now,
      };
    default:
      return { status, waitingSince: null, resolvedAt: null };
  }
}

/** The client wrote again: the ball is on our side. */
export function stateAfterClient(
  current: RequestState,
  at: Date,
): RequestState {
  return {
    status: PlatformRequestStatus.IN_PROGRESS,
    waitingSince: current.waitingSince ?? at,
    resolvedAt: null,
  };
}

/** We answered: now the client is awaited. */
export function stateAfterReply(): RequestState {
  return {
    status: PlatformRequestStatus.WAITING,
    waitingSince: null,
    resolvedAt: null,
  };
}

/** The state of a Telegram talk from everything that happened in it, whatever order the events came in. */
export function stateFromEvents(
  events: readonly Pick<PlatformRequestEvent, 'kind' | 'at' | 'eventKey'>[],
): RequestState {
  const ordered = [...events].sort(
    (a, b) =>
      a.at.getTime() - b.at.getTime() || a.eventKey.localeCompare(b.eventKey),
  );
  let state: RequestState = {
    status: PlatformRequestStatus.NEW,
    waitingSince: null,
    resolvedAt: null,
  };
  for (const { kind, at } of ordered)
    switch (kind) {
      case PlatformRequestEventKind.CLIENT_WROTE:
        state =
          state.status === PlatformRequestStatus.NEW
            ? { ...state, waitingSince: state.waitingSince ?? at }
            : stateAfterClient(state, at);
        break;
      case PlatformRequestEventKind.ANSWERED:
        state = stateAfterReply();
        break;
      case PlatformRequestEventKind.CLOSED:
        state = {
          status: PlatformRequestStatus.RESOLVED,
          waitingSince: null,
          resolvedAt: at,
        };
        break;
      case PlatformRequestEventKind.REOPENED:
        state = stateAfterClient(state, at);
        break;
    }
  return state;
}
