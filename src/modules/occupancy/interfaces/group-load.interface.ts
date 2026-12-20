import { SessionLoad } from './session-load.interface.js';

/** What group sessions add to the load (docs/companies-groups-tech.md, 4.2). */
export interface GroupLoad {
  sessions: readonly SessionLoad[];
  /** Staff who only lead group sessions: nobody can book the rest of their shift, so it is no capacity. */
  groupOnlyStaffIds: ReadonlySet<string>;
}
