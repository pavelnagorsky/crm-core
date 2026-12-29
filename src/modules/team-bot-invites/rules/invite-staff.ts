import { StaffKind } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { DayBoard } from '../../calendar/interfaces/day-board.interface.js';
import { ClientInviteCandidate } from '../../clients/interfaces/client-invite-candidate.interface.js';
import { MIN_WINDOW_MINUTES } from '../constants/team-bot-invites.constants.js';
import { InviteStaff } from '../interfaces/invite-staff.interface.js';

/** People with a window a visit fits into. `trainers` lead only groups: nobody is booked to them alone. */
export function freeStaff(
  { staff }: DayBoard,
  trainers: ReadonlySet<string>,
): InviteStaff[] {
  return staff
    .filter(({ id, kind }) => kind === StaffKind.PERSON && !trainers.has(id))
    .map(({ id, name, free }) => ({
      id,
      name,
      free: free.filter(
        ({ from, to }) =>
          TimeUtils.hhmmToMinutes(to) - TimeUtils.hhmmToMinutes(from) >=
          MIN_WINDOW_MINUTES,
      ),
    }))
    .filter(({ free }) => free.length > 0);
}

/** The favourite master of the client, or the last one, when they are free. */
export function staffOf(
  { favouriteStaffId, lastStaffId }: ClientInviteCandidate,
  free: readonly InviteStaff[],
): InviteStaff | null {
  return (
    free.find(({ id }) => id === favouriteStaffId) ??
    free.find(({ id }) => id === lastStaffId) ??
    null
  );
}
