import { defineDomainEvent } from '../../domain-events/define-domain-event.js';
import { GroupSessionState } from '../interfaces/group-session-state.interface.js';

/**
 * Facts of a group session, subject `GROUP_SESSION` with the version of the session; and of its
 * series, subject the series (docs/companies-groups-tech.md, 8.1).
 */

export const GroupSessionCreated = defineDomainEvent<{
  sessionId: string;
  after: GroupSessionState;
}>('group-session.created');

/** The generator added sessions to a series: its permanent members are to be enrolled. */
export const GroupSeriesExtended = defineDomainEvent<{
  seriesId: string;
  sessionIds: string[];
}>('group-series.extended');
