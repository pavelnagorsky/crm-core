import { ServiceStatus } from '@prisma/client';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** Facts of a service bundle (a package of services). Subject: `SERVICE`. */

export const ServiceBundleCreated = defineDomainEvent<{ bundleId: string }>(
  'service-bundle.created',
);

export const ServiceBundleUpdated = defineDomainEvent<{ bundleId: string }>(
  'service-bundle.updated',
);

/** Active or inactive; the journal shows it as an update. */
export const ServiceBundleStatusChanged = defineDomainEvent<{
  bundleId: string;
  status: ServiceStatus;
}>('service-bundle.status-changed');

export const ServiceBundleDeleted = defineDomainEvent<{ bundleId: string }>(
  'service-bundle.deleted',
);
