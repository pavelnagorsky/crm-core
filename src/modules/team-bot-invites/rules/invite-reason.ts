import { differenceInCalendarDays } from 'date-fns';
import { ClientInviteCandidate } from '../../clients/interfaces/client-invite-candidate.interface.js';
import {
  GONE_DAYS,
  NO_TERM_DAYS,
  RHYTHM_VISITS,
} from '../constants/team-bot-invites.constants.js';
import { InviteReasonKind } from '../enums/invite-reason-kind.enum.js';
import { InviteReason } from '../interfaces/invite-reason.interface.js';

const WEEK_DAYS = 7;

/** Why to invite the client to the day; null: it is too early. `serviceDays` - the term of the last service. */
export function inviteReason(
  { visitsCount, avgIntervalDays, lastVisitDay }: ClientInviteCandidate,
  serviceDays: number | null,
  day: string,
): InviteReason | null {
  const passedDays = differenceInCalendarDays(day, lastVisitDay);
  const longAgo = {
    kind: InviteReasonKind.LONG_AGO,
    everyDays: null,
    passedDays,
  };
  if (passedDays >= GONE_DAYS) return longAgo;
  // Zero: several visits in one day are no rhythm.
  const usual = (visitsCount >= RHYTHM_VISITS && avgIntervalDays) || null;
  const term = usual ?? serviceDays;
  if (!term) return passedDays >= NO_TERM_DAYS ? longAgo : null;
  const everyDays = Math.max(term, WEEK_DAYS);
  return passedDays >= everyDays
    ? {
        kind: usual ? InviteReasonKind.USUAL : InviteReasonKind.SERVICE,
        everyDays,
        passedDays,
      }
    : null;
}

/** Whose term has just come goes first, those without a term after them, those gone for half a year last. */
export function byInviteOrder(a: InviteReason, b: InviteReason): number {
  return (
    groupOf(a) - groupOf(b) ||
    lateness(a) - lateness(b) ||
    a.passedDays - b.passedDays
  );
}

function groupOf({ everyDays, passedDays }: InviteReason): number {
  if (everyDays) return 0;
  return passedDays < GONE_DAYS ? 1 : 2;
}

const lateness = ({ everyDays, passedDays }: InviteReason) =>
  everyDays ? passedDays / everyDays : 0;
