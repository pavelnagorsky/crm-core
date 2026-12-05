import { ServiceStatus } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AbonementPublicRow } from '../constants/abonement-public.include.js';
import { PublicAbonement } from '../interfaces/public-abonement.interface.js';
import { soldAccount } from './loyalty-sale.rules.js';

/** A line, a service or a level covers the abonement when it was not removed before the sale (docs/loyalty-stage3-api.md, «Состав»). */
function covers(removedAt: Date | null, issuedAt: Date): boolean {
  return removedAt === null || removedAt > issuedAt;
}

/**
 * Locations where the abonement works: those with a covered, active service on a covered
 * line (the rule «Состав» of docs/loyalty-stage3-api.md).
 */
export function abonementLocationIds(account: AbonementPublicRow): string[] {
  const row = soldAccount(account);
  const ids = new Set<string>();
  for (const counter of row.counters) {
    const line = counter.templateLine;
    if (!line || !covers(line.removedAt, row.issuedAt)) continue;
    for (const item of line.services)
      if (
        item.service.status === ServiceStatus.ACTIVE &&
        covers(item.removedAt, row.issuedAt)
      )
        ids.add(item.locationId);
  }
  return [...ids];
}

/**
 * The abonement as a guest sees it at the location: the counters whose lines cover a service
 * there (removed ones that still work for the sold abonement included), their free visits
 * (`reserved` holds visits of upcoming bookings by counter), the last day and the freeze that
 * covers `today` (`YYYY-MM-DD`). Null when nothing of it works at the location or the term is over.
 */
export function publicAbonement(
  account: AbonementPublicRow,
  locationId: string,
  reserved: ReadonlyMap<string, number>,
  today: string,
): PublicAbonement | null {
  const row = soldAccount(account);
  const validUntil = row.validUntil ? TimeUtils.dateOnlyStr(row.validUntil) : null;
  if (validUntil !== null && validUntil < today) return null;
  const startDeadline = row.abonement?.startDeadline;
  if (
    validUntil === null &&
    startDeadline &&
    TimeUtils.dateOnlyStr(startDeadline) < today
  )
    return null;
  let remaining = 0;
  let total = 0;
  let working = false;
  const services = new Set<string>();
  for (const counter of row.counters) {
    const line = counter.templateLine;
    if (!line || !covers(line.removedAt, row.issuedAt)) continue;
    const here = line.services.filter(
      (item) =>
        item.locationId === locationId &&
        item.service.status === ServiceStatus.ACTIVE &&
        covers(item.removedAt, row.issuedAt),
    );
    if (here.length === 0) continue;
    working = true;
    total += counter.initialVisits;
    remaining += Math.max(counter.balance - (reserved.get(counter.id) ?? 0), 0);
    for (const item of here) services.add(item.service.title);
  }
  if (!working) return null;
  const frozen = row.freezes.find(
    (freeze) =>
      TimeUtils.dateOnlyStr(freeze.startDate) <= today &&
      today <= TimeUtils.dateOnlyStr(freeze.endDate),
  );
  return {
    name: row.name,
    remaining,
    total,
    validUntil,
    frozenUntil: frozen ? TimeUtils.dateOnlyStr(frozen.endDate) : null,
    services: [...services].sort((a, b) => a.localeCompare(b)),
  };
}
