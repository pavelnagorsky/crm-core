import { CalendarSlotCandidate } from './calendar-slot-candidate.interface.js';
import { CalendarSlotItem } from './calendar-slot-item.interface.js';

/** A visit to place: its items in order, who can take each, and the slot grid. */
export interface SlotStartRequest {
  items: CalendarSlotItem[];
  /** Items start together (a parallel bundle) and need distinct staff. */
  parallel: boolean;
  candidatesByService: ReadonlyMap<string, CalendarSlotCandidate[]>;
  /** Starts before this minute of the day are skipped (minimum notice today). */
  earliestMinute: number;
  /** Slot grid step in minutes, from local midnight. */
  interval: number;
}
