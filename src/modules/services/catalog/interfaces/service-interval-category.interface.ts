import { ServiceStatus } from '@prisma/client';

/** A category of the «Напомнить о повторе» screen with its services, in catalog order. */
export interface ServiceIntervalCategory {
  /** Null for services without a category. */
  id: string | null;
  name: string;
  services: {
    id: string;
    title: string;
    status: ServiceStatus;
    repeatIntervalDays: number | null;
  }[];
}
