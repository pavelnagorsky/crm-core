import { Injectable } from '@nestjs/common';
import { ServiceKind } from '@prisma/client';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { DraftCatalog } from '../interfaces/draft-catalog.interface.js';

/** Bundles and group classes are booked in the cabinet. */
@Injectable()
export class DraftCatalogs {
  constructor(
    private readonly services: ServiceCatalogFacade,
    private readonly staff: StaffService,
  ) {}

  async load(locationId: string): Promise<DraftCatalog> {
    const [{ services, categories }, staff] = await Promise.all([
      this.services.loadForBooking(locationId),
      this.staff.listActiveWithServices(locationId),
    ]);
    const performed = new Set(
      staff.flatMap(({ staffServices }) =>
        staffServices.map(({ serviceId }) => serviceId),
      ),
    );
    return {
      services: services.filter(
        ({ id, kind }) => kind === ServiceKind.INDIVIDUAL && performed.has(id),
      ),
      categories: categories.map(({ id, name }) => ({ id, name })),
      staff,
    };
  }
}
