import { CalendarSlotCandidate } from './calendar-slot-candidate.interface.js';
import { CalendarSlotItem } from './calendar-slot-item.interface.js';

/** What a slot request asks for: items in order with their lengths and who can take each item. */
export interface CalendarSlotSelection {
  candidateStaff: CalendarSlotCandidate[];
  slotItems: CalendarSlotItem[];
  executionMode: string;
  candidatesByService: Map<string, CalendarSlotCandidate[]>;
}
