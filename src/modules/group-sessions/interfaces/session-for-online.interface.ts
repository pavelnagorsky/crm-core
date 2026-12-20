import { GroupSession } from '@prisma/client';

/** A scheduled session with the name of who leads it, for the online schedule. */
export interface SessionForOnline extends GroupSession {
  staffName: string;
}
