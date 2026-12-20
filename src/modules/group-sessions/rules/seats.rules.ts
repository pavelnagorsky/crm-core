import { SeatsAvailability } from '../interfaces/seats-availability.interface.js';
import { SeatsInput } from '../interfaces/seats-input.interface.js';

/**
 * Free seats of a session (docs/companies-groups-tech.md, 6.2): until the cutoff they belong to
 * the waitlist first, so nobody gets ahead of the queue.
 */
export function seatsAvailability(input: SeatsInput): SeatsAvailability {
  const free = Math.max(0, input.seats - input.taken);
  const heldForWaitlist = input.cutoffPassed
    ? 0
    : Math.min(free, input.waiting);
  return { free, heldForWaitlist, seatsLeft: free - heldForWaitlist };
}
