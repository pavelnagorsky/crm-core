import { PlannedLine } from '../../calendar/interfaces/planned-line.interface.js';

/** A planned line with its service id (docs/booking-party-api.md). */
export interface PartyLine extends PlannedLine {
  serviceId: string;
}
