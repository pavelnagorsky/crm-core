import { GroupSession } from '@prisma/client';

/** A session with the title of its service. */
export interface SessionWithService extends GroupSession {
  service: { title: string };
}
