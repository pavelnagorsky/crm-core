import { Injectable } from '@nestjs/common';
import { DurationMode, StaffKind } from '@prisma/client';
import { durationText } from '../../../shared/time/duration-text.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { VisitRequest } from '../interfaces/visit-request.interface.js';

/** The services of a request in words. */
@Injectable()
export class BotServices {
  constructor(private readonly catalog: ServiceCatalogFacade) {}

  /** «Маникюр с покрытием, 1 ч 30 мин.» */
  async text(
    locationId: string,
    { bundleId, serviceIds, durations }: VisitRequest,
  ): Promise<string> {
    const { services, bundles } = await this.catalog.loadForBooking(locationId);
    if (bundleId)
      return `${bundles.find(({ id }) => id === bundleId)?.title ?? ''}.`;
    const chosen = serviceIds.flatMap(
      (id) => services.find((service) => service.id === id) ?? [],
    );
    const minutes = chosen.reduce(
      (sum, { id, durationMinutes }) =>
        sum +
        (durations.find(({ serviceId }) => serviceId === id)?.minutes ??
          durationMinutes),
      0,
    );
    const titles = chosen.map(({ title }) => title).join(', ');
    return `${titles}, ${durationText(minutes)}.`;
  }

  /** Who does the services of a request, people or resources: one kind for a visit. */
  async performerKind(
    locationId: string,
    { serviceIds }: VisitRequest,
  ): Promise<StaffKind> {
    const { services } = await this.catalog.loadForBooking(locationId);
    const service = services.find(({ id }) => id === serviceIds[0]);
    return service?.performerKind ?? StaffKind.PERSON;
  }

  /** Services booked by the hour: their length is a part of the text. */
  async hourlyIds(locationId: string): Promise<Set<string>> {
    const { services } = await this.catalog.loadForBooking(locationId);
    return new Set(
      services
        .filter(({ durationMode }) => durationMode === DurationMode.RANGE)
        .map(({ id }) => id),
    );
  }
}
