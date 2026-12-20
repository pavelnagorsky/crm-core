import { GroupSession } from '@prisma/client';
import { GroupSessionState } from '../interfaces/group-session-state.interface.js';

export function toGroupSessionState(session: GroupSession): GroupSessionState {
  return {
    status: session.status,
    serviceId: session.serviceId,
    staffId: session.staffId,
    startAt: session.startAt.toISOString(),
    endAt: session.endAt.toISOString(),
    seats: session.seats,
    seriesId: session.seriesId,
  };
}
