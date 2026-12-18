import { ServiceDuration } from '../../interfaces/service-duration.interface.js';

/** A service of a saved booking line: its length rules and buffer. */
export interface ServiceLineTiming extends ServiceDuration {
  id: string;
  bufferMinutes: number;
  /** Guests on one resource; null - one guest. */
  peopleMax: number | null;
}
