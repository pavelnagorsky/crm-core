import { SessionStaffProblem } from '../enums/session-staff-problem.enum.js';

/** Future sessions whose staff member may not lead them: how many and the first one. */
export interface SessionAttention {
  count: number;
  first: {
    sessionId: string;
    serviceTitle: string;
    staffName: string;
    startAt: Date;
    problem: SessionStaffProblem;
  } | null;
}
