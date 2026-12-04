import { ServiceStatus } from '@prisma/client';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** Facts of a service of a location. Subject: `SERVICE`. */

export const ServiceCreated = defineDomainEvent<{ serviceId: string }>(
  'service.created',
);

export const ServiceUpdated = defineDomainEvent<{ serviceId: string }>(
  'service.updated',
);

/** Active or inactive; the journal shows it as an update. */
export const ServiceStatusChanged = defineDomainEvent<{
  serviceId: string;
  status: ServiceStatus;
}>('service.status-changed');

export const ServiceDeleted = defineDomainEvent<{ serviceId: string }>(
  'service.deleted',
);
