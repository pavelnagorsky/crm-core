import {
  EarningChangeReason,
  GroupSessionStatus,
  StaffEarningType,
} from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { SessionForPayroll } from '../../group-sessions/interfaces/session-for-payroll.interface.js';
import { GROUP_SESSION_LINE_PREFIX } from '../../payroll/constants/payroll-sync.constants.js';
import { CommissionSourceLine } from '../../payroll/earnings/interfaces/commission-source-line.interface.js';

/**
 * What the trainer earns for a group session as it is now (docs/companies-groups-tech.md, 7.3): the
 * rate of the session and the rate of every person who came, `attendees`. A session nobody came to
 * or a cancelled one earns nothing. Visits are often marked during the session, so its end does not
 * matter.
 */
export function groupSessionLines(
  session: SessionForPayroll,
  attendees: number,
  timezone: string,
): CommissionSourceLine[] {
  const common = {
    staffId: session.staffId,
    active: session.status === GroupSessionStatus.SCHEDULED && attendees > 0,
    originalOn: TimeUtils.dateOnly(
      TimeUtils.zonedDateStr(session.startAt, timezone),
    ),
    correctionReason: EarningChangeReason.GROUP_SESSION_CHANGED,
    description: session.service.title,
    refs: { groupSessionId: session.id },
  };
  const key = `${GROUP_SESSION_LINE_PREFIX}${session.id}`;
  return [
    {
      ...common,
      lineKey: `${key}:session`,
      type: StaffEarningType.GROUP_SESSION_RATE,
    },
    {
      ...common,
      lineKey: `${key}:attendees`,
      type: StaffEarningType.GROUP_ATTENDEE_RATE,
      attendees,
    },
  ];
}
