import { Injectable, NotFoundException } from '@nestjs/common';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { ServiceWriteService } from '../../services/service-write/services/service-write.service.js';
import { MailingServiceIntervalsDto } from '../dto/mailing-service-intervals.dto.js';
import { UpdateMailingServiceIntervalsDto } from '../dto/update-mailing-service-intervals.dto.js';
import { MailingBrandService } from './mailing-brand.service.js';

/** «Напомнить о повторе» of the services of a location, from the mailings screen (section 3.5). */
@Injectable()
export class MailingServiceIntervalsService {
  constructor(
    private readonly brand: MailingBrandService,
    private readonly catalog: ServiceCatalogFacade,
    private readonly services: ServiceWriteService,
  ) {}

  async list(brandId: string, locationId: string): Promise<MailingServiceIntervalsDto> {
    await this.assertLocation(brandId, locationId);
    return { categories: await this.catalog.intervalCatalog(locationId) };
  }

  /** The services module writes them: one `service.updated` per changed service. */
  async update(brandId: string, dto: UpdateMailingServiceIntervalsDto, actor: AuditActor): Promise<void> {
    await this.assertLocation(brandId, dto.locationId);
    await this.services.updateRepeatIntervals(
      dto.locationId,
      dto.items.map((item) => ({
        serviceId: item.serviceId,
        repeatIntervalDays: item.repeatIntervalDays ?? null,
      })),
      actor,
    );
  }

  private async assertLocation(brandId: string, locationId: string): Promise<void> {
    const context = await this.brand.context(brandId);
    if (!context.locations.some((location) => location.id === locationId))
      throw new NotFoundException('Location not found');
  }
}
