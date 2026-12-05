import { TimeUtils } from '../../../shared/time/time.utils.js';
import { DomainEventData } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { ABONEMENT_EXPIRING_NOTICE_HOUR } from '../constants/loyalty-abonements.constants.js';
import { AbonementsExpiring } from '../events/abonement.events.js';
import { AbonementExpiringCandidate } from '../interfaces/abonement-expiring-candidate.interface.js';

/** The reminder goes from 12:00 of the account zone, not earlier in the day. */
export function isReminderTime(now: Date, timezone: string): boolean {
  return (
    TimeUtils.toZonedParts(now, timezone).hour >= ABONEMENT_EXPIRING_NOTICE_HOUR
  );
}

/** The staff summary of the abonements of one sale location whose clients were just reminded. */
export function abonementsExpiringSummary(
  reminded: readonly AbonementExpiringCandidate[],
): DomainEventData<typeof AbonementsExpiring> {
  return {
    count: reminded.length,
    visits: reminded.reduce((sum, row) => sum + row.visits, 0),
    until: reminded
      .map((row) => row.validUntil)
      .reduce((latest, day) => (day > latest ? day : latest)),
  };
}

/** Free visits of an account: what its counters hold less the visits held by bookings. */
export function freeVisits(
  counters: readonly { id: string; balance: number }[],
  reserved: ReadonlyMap<string, number>,
): number {
  return counters.reduce(
    (sum, counter) =>
      sum + Math.max(0, counter.balance - (reserved.get(counter.id) ?? 0)),
    0,
  );
}
