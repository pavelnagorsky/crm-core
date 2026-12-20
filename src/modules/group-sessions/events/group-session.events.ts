import { GroupWaitlistStatus } from '@prisma/client';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';
import { GroupSeriesChangeKind } from '../enums/group-series-change-kind.enum.js';
import { GroupSessionChangeKind } from '../enums/group-session-change-kind.enum.js';
import { GroupSeriesState } from '../interfaces/group-series-state.interface.js';
import { GroupSessionState } from '../interfaces/group-session-state.interface.js';

/**
 * Facts of a group session, subject `GROUP_SESSION` with the version of the session; and of its
 * series, subject the series (docs/companies-groups-tech.md, 8.1).
 */

export const GroupSessionCreated = defineDomainEvent<{
  sessionId: string;
  after: GroupSessionState;
}>('group-session.created');

export const GroupSessionChanged = defineDomainEvent<{
  sessionId: string;
  before: GroupSessionState;
  after: GroupSessionState;
  changed: GroupSessionChangeKind[];
}>('group-session.changed');

export const GroupSessionCancelled = defineDomainEvent<{
  sessionId: string;
  after: GroupSessionState;
  reason: string | null;
}>('group-session.cancelled');

/**
 * A guest left the waitlist, was taken off it or could not be booked: the next in line may fit. Does not raise the
 * version of the session.
 */
export const GroupSessionWaitlistChanged = defineDomainEvent<{
  sessionId: string;
  entryId: string;
  status: GroupWaitlistStatus;
}>('group-session.waitlist-changed');

/** The generator or new weekdays added sessions: the permanent members are to be enrolled. */
export const GroupSeriesExtended = defineDomainEvent<{
  seriesId: string;
  sessionIds: string[];
}>('group-series.extended');

/** One per edit of «this and the following», whatever the number of sessions. */
export const GroupSeriesChanged = defineDomainEvent<{
  seriesId: string;
  operationId: string;
  fromStartAt: string;
  changed: GroupSeriesChangeKind[];
  after: GroupSeriesState;
  /** Clients of the sessions that moved, changed the staff member or were dropped. */
  clientIds: string[];
}>('group-series.changed');

/** A client joined the group and is booked for its sessions; one for all of those bookings. */
export const GroupSeriesEnrolled = defineDomainEvent<{
  seriesId: string;
  memberId: string;
  clientId: string;
  partySize: number;
  /** The first session the client is booked for. */
  fromStartAt: string;
  /** Staff tell the client about it. */
  notifyClient: boolean;
}>('group-series.enrolled');

/** A client was taken off the group; the bookings are cancelled after it. */
export const GroupSeriesLeft = defineDomainEvent<{
  seriesId: string;
  memberId: string;
  clientId: string;
  /** The bookings from this session on are cancelled. */
  fromStartAt: string;
}>('group-series.left');

/** «This and the following» was cancelled: the series makes no more sessions. */
export const GroupSeriesEnded = defineDomainEvent<{
  seriesId: string;
  operationId: string;
  fromStartAt: string;
  after: GroupSeriesState;
  reason: string | null;
  clientIds: string[];
}>('group-series.ended');
