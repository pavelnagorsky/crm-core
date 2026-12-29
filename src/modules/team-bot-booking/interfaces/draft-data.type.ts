import { Prisma } from '@prisma/client';

/** Answers of the person; the state of the draft belongs to BookingDraftRows. */
export type DraftData = Partial<
  Pick<
    Prisma.TeamBookingDraftUncheckedCreateInput,
    | 'editing'
    | 'serviceFirst'
    | 'clientId'
    | 'clientName'
    | 'clientPhone'
    | 'isNewClient'
    | 'isAnonymous'
    | 'durationMinutes'
    | 'staffId'
    | 'day'
    | 'time'
    | 'shownDay'
    | 'windowFrom'
    | 'windowTo'
    | 'total'
  > & { serviceIds: string[]; staffIds: string[] }
>;
