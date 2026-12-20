import { GroupSession, Prisma } from '@prisma/client';
import { GroupSeriesChangeKind } from '../enums/group-series-change-kind.enum.js';
import { GroupSessionChangeKind } from '../enums/group-session-change-kind.enum.js';
import { SessionDraft } from './session-draft.interface.js';

/** What an edit does with every session it takes. */
export interface SessionEditPlan {
  /** Sessions that change and stay. */
  changed: {
    session: GroupSession;
    next: Pick<GroupSession, 'staffId' | 'startAt' | 'endAt' | 'seats'>;
    kinds: GroupSessionChangeKind[];
  }[];
  /** Sessions on days the new rule does not have: cancelled. */
  dropped: GroupSession[];
  /** Sessions on days only the new rule has. */
  added: SessionDraft[];
  /** The new rule of the series; null when it stays. */
  series: {
    kinds: GroupSeriesChangeKind[];
    data: Prisma.GroupSeriesUncheckedUpdateInput;
  } | null;
}
