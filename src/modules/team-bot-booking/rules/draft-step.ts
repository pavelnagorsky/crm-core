import { TeamBookingDraft, TeamBookingDraftStep } from '@prisma/client';

export function hasClient(draft: TeamBookingDraft): boolean {
  return (
    draft.clientId !== null ||
    draft.isAnonymous ||
    (draft.isNewClient && !!draft.clientName && !!draft.clientPhone)
  );
}

/** The name looked for on the step «Клиент»; of a chosen client it is the name typed with their number. */
export const soughtNameOf = ({
  clientId,
  clientName,
  editing,
}: TeamBookingDraft) =>
  clientId && editing !== TeamBookingDraftStep.CLIENT ? null : clientName;

/** The day on the step «Время». */
export const shownDayOf = ({ editing, shownDay, day }: TeamBookingDraft) =>
  (editing === TeamBookingDraftStep.TIME && shownDay) || day;

/** The step the person went back to, else the first one without an answer. */
export function stepOf(
  draft: TeamBookingDraft,
  { hourly }: { hourly: boolean },
): TeamBookingDraftStep {
  if (draft.editing) return draft.editing;
  if (!draft.serviceFirst && !hasClient(draft))
    return TeamBookingDraftStep.CLIENT;
  if (!draft.serviceIds.length) return TeamBookingDraftStep.SERVICE;
  if (hourly && !draft.durationMinutes) return TeamBookingDraftStep.DURATION;
  if (!draft.day || !draft.time) return TeamBookingDraftStep.TIME;
  return hasClient(draft)
    ? TeamBookingDraftStep.CHECK
    : TeamBookingDraftStep.CLIENT;
}
