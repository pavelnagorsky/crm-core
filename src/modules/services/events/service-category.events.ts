import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** Facts of a service category. Subject: `SERVICE` (the journal files categories under services). */

export const ServiceCategoryCreated = defineDomainEvent<{
  categoryId: string;
}>('service-category.created');

export const ServiceCategoryUpdated = defineDomainEvent<{
  categoryId: string;
}>('service-category.updated');

export const ServiceCategoryDeleted = defineDomainEvent<{
  categoryId: string;
}>('service-category.deleted');
