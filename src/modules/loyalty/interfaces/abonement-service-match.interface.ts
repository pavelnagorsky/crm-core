import { ServiceStatus } from '@prisma/client';

/** «Подберём по названию»: the service of the target location with the same title, if any. */
export interface AbonementServiceMatch {
  serviceId: string;
  match: {
    id: string;
    title: string;
    locationId: string;
    status: ServiceStatus;
  } | null;
}
