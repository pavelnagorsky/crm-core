import { DurationMode, TeamBookingDraft } from '@prisma/client';
import { MULTI_SERVICE_MAX_ITEMS } from '../../services/constants/multi-service.constants.js';
import { BookingStaff } from '../../staff/interfaces/booking-staff.interface.js';
import { SHOWN_DURATIONS } from '../constants/team-bot-booking.constants.js';
import { DraftCatalog } from '../interfaces/draft-catalog.interface.js';

export type DraftService = DraftCatalog['services'][number];

/** The services of the draft in its order; one that is not booked any more is left out. */
export function chosenServices(
  { services }: DraftCatalog,
  ids: readonly string[],
): DraftService[] {
  return ids.flatMap(
    (id) => services.find((service) => service.id === id) ?? [],
  );
}

/** Who performs all of the services. */
export function performersOf(
  { staff }: DraftCatalog,
  serviceIds: readonly string[],
): BookingStaff[] {
  return staff.filter(({ staffServices }) =>
    serviceIds.every((id) => staffServices.some((row) => row.serviceId === id)),
  );
}

/** What the person may choose now: of the chosen master, and next to the chosen services when one is added. */
export function offeredServices(
  catalog: DraftCatalog,
  staffId: string | null,
  chosen: readonly DraftService[] = [],
): DraftService[] {
  if (chosen.length >= MULTI_SERVICE_MAX_ITEMS) return [];
  return catalog.services.filter(
    (service) =>
      performersOf(catalog, [service.id]).some(
        ({ id }) => !staffId || id === staffId,
      ) &&
      chosen.every(
        (other) =>
          other.id !== service.id &&
          other.performerKind === service.performerKind &&
          !(isHourly(other) && isHourly(service)),
      ),
  );
}

export const isHourly = ({ durationMode }: DraftService) =>
  durationMode === DurationMode.RANGE;

/** The lengths an hourly service is booked for. */
export function durationsOf(service: DraftService): number[] {
  const { durationMinMinutes, durationMaxMinutes, durationStepMinutes } =
    service;
  const [from, to, step] = [
    durationMinMinutes ?? service.durationMinutes,
    durationMaxMinutes ?? service.durationMinutes,
    durationStepMinutes ?? 30,
  ];
  return Array.from(
    { length: Math.floor((to - from) / step) + 1 },
    (_, index) => from + index * step,
  ).slice(0, SHOWN_DURATIONS);
}

/** Whether the length is one the service is booked for, also one longer than the buttons show. */
export function isDurationOf(service: DraftService, minutes: number): boolean {
  const from = service.durationMinMinutes ?? service.durationMinutes;
  return (
    minutes >= from &&
    minutes <= (service.durationMaxMinutes ?? service.durationMinutes) &&
    (minutes - from) % (service.durationStepMinutes ?? 30) === 0
  );
}

export function visitMinutes(
  services: readonly DraftService[],
  { durationMinutes }: Pick<TeamBookingDraft, 'durationMinutes'>,
): number {
  return services.reduce(
    (sum, service) =>
      sum +
      (isHourly(service)
        ? (durationMinutes ?? service.durationMinutes)
        : service.durationMinutes),
    0,
  );
}
