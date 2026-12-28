import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ClientBotLinkTarget } from '../../client-bot/interfaces/client-bot-link-target.interface.js';
import { ClientBotLinks } from '../../client-bot/services/client-bot-links.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { BotPerformers } from './bot-performers.service.js';
import { BotPlaces } from './bot-places.service.js';

/** Links staff copy: to the bot, a location, a service or a master of this business. */
@Injectable()
export class BotLinkTargets {
  constructor(
    private readonly links: ClientBotLinks,
    private readonly locations: LocationService,
    private readonly catalog: ServiceCatalogFacade,
    private readonly places: BotPlaces,
    private readonly performers: BotPerformers,
  ) {}

  async urlFor(brandId: string, target: ClientBotLinkTarget): Promise<string> {
    if (!(await this.isOf(brandId, target))) throw new NotFoundException();
    const url = await this.links.urlFor(brandId, target);
    if (!url)
      throw new AppException(
        ErrorCode.CLIENT_BOT_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return url;
  }

  private async isOf(
    brandId: string,
    { locationId, serviceId, staffId }: ClientBotLinkTarget,
  ): Promise<boolean> {
    if (!locationId) return !serviceId && !staffId;
    const locations = await this.locations.listByBrand(brandId);
    if (!locations.some(({ id }) => id === locationId)) return false;
    if (serviceId) {
      const { services } = await this.catalog.loadForBooking(locationId);
      if (!services.some(({ id }) => id === serviceId)) return false;
    }
    if (staffId) {
      const place = await this.places.find(locationId);
      if (!(await this.performers.find(place, staffId))) return false;
    }
    return true;
  }
}
