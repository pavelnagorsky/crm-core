import { Prisma } from '@prisma/client';
import { ScheduledSession } from '../interfaces/scheduled-session.interface.js';

export const SCHEDULED_SESSION_SELECT = {
  id: true,
  staffId: true,
  startAt: true,
  endAt: true,
  seats: true,
  seriesId: true,
  version: true,
  service: { select: { title: true } },
  staff: { select: { name: true } },
} satisfies Prisma.GroupSessionSelect;

export function toScheduledSession({
  service,
  staff,
  ...session
}: Prisma.GroupSessionGetPayload<{
  select: typeof SCHEDULED_SESSION_SELECT;
}>): ScheduledSession {
  return { ...session, serviceTitle: service.title, staffName: staff.name };
}
