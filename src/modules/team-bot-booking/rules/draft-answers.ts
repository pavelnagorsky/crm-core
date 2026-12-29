import { TeamBookingDraft, TeamBookingDraftStep } from '@prisma/client';
import { DraftData } from '../interfaces/draft-data.type.js';

/** What each answer writes. An answer closes the step the person went back to. */

const NOBODY = {
  clientId: null,
  clientName: null,
  clientPhone: null,
  isNewClient: false,
  isAnonymous: false,
} satisfies DraftData;

const NO_WINDOW = { windowFrom: null, windowTo: null } satisfies DraftData;

/** `typedAs`: the name typed with the number of a client who is called otherwise. */
export function knownClient(clientId: string, typedAs?: string): DraftData {
  return {
    ...NOBODY,
    clientId,
    clientName: typedAs ?? null,
    editing: null,
  };
}

export function newClient(client: {
  name: string | null;
  phone: string | null;
}): DraftData {
  return {
    ...NOBODY,
    isNewClient: true,
    clientName: client.name,
    clientPhone: client.phone,
    editing: null,
  };
}

export const withoutClient = (): DraftData => ({
  ...NOBODY,
  isAnonymous: true,
  editing: null,
});

/** A name was looked for: «Новый клиент: Оля» needs it. The chosen client stays until another one is chosen. */
export const soughtName = (
  { clientId }: TeamBookingDraft,
  name: string,
): DraftData => ({
  ...(!clientId && NOBODY),
  clientName: name,
});

export function pickedService(
  draft: TeamBookingDraft,
  serviceId: string,
): DraftData {
  return draft.editing === TeamBookingDraftStep.ADD_SERVICE
    ? {
        serviceIds: [...new Set([...draft.serviceIds, serviceId])],
        editing: null,
      }
    : pickedServices([serviceId]);
}

export const pickedServices = (serviceIds: string[]): DraftData => ({
  serviceIds,
  durationMinutes: null,
  editing: null,
});

/** Null: whoever is free. The window belonged to another master. */
export const pickedStaff = (staffId: string | null): DraftData => ({
  staffId,
  ...NO_WINDOW,
  editing: null,
});

/** With a time chosen the day is only looked at: «Назад к записи» keeps the time. */
export const pickedDay = (draft: TeamBookingDraft, day: string): DraftData =>
  draft.time
    ? {
        shownDay: day,
        ...NO_WINDOW,
        editing: TeamBookingDraftStep.TIME,
      }
    : keptDay(draft, day);

/** A day named before its step. */
export const keptDay = (draft: TeamBookingDraft, day: string): DraftData => ({
  day,
  time: null,
  ...(day !== draft.day && NO_WINDOW),
});

export const pickedTime = (time: string, day: string): DraftData => ({
  time,
  day,
});

/** «Изменить», «Другое время», «Добавить услугу»; the check closes what was opened. */
export const openedStep = (
  draft: TeamBookingDraft,
  step: TeamBookingDraftStep,
): DraftData => ({
  // A name looked for on the step «Клиент» is not of the chosen client.
  ...(draft.clientId &&
    [step, draft.editing].includes(TeamBookingDraftStep.CLIENT) && {
      clientName: null,
    }),
  editing: step === TeamBookingDraftStep.CHECK ? null : step,
  shownDay: null,
  ...(step === TeamBookingDraftStep.TIME && NO_WINDOW),
});
