import { GroupSeries, GroupSession, GroupWaitlistEntry } from '@prisma/client';
import { SeatsAvailability } from '../../group-sessions/interfaces/seats-availability.interface.js';
import { GroupSessionParticipant } from './group-session-participant.interface.js';

/** A session with everyone in it, as its window shows. */
export interface GroupSessionWindow {
  session: GroupSession;
  serviceTitle: string;
  seatsPerBooking: number;
  staffName: string;
  series: GroupSeries | null;
  seatsTaken: number;
  availability: SeatsAvailability;
  participants: GroupSessionParticipant[];
  /** Guests waiting, in line; empty once the session started. */
  waitlist: GroupWaitlistEntry[];
  /** The line stops enrolling then; null when it already did. */
  waitlistClosesAt: Date | null;
}
