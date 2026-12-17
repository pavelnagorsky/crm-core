import { CalendarSlotCandidate } from './calendar-slot-candidate.interface.js';
import { CalendarSlotItem } from './calendar-slot-item.interface.js';

/** A visit to place: its items in order, who can take each, and the slot grid. */
export interface SlotStartRequest {
  /** Lines of one stage start together and need distinct staff. */
  items: CalendarSlotItem[];
  /** Who can take each line, by line index. */
  candidatesByLine: readonly CalendarSlotCandidate[][];
  /** Starts before this minute of the day are skipped (minimum notice today). */
  earliestMinute: number;
  /** Slot grid step in minutes, from local midnight. */
  interval: number;
}
