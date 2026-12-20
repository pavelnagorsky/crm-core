import { SessionForOnline } from '../../group-sessions/interfaces/session-for-online.interface.js';

/** A session guests can book now, with the seats left for them. */
export interface OpenGroupSession extends SessionForOnline {
  seatsLeft: number;
}
