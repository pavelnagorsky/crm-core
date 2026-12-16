import { Injectable } from '@nestjs/common';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import { LocationDeleted, LocationUpdated } from '../../location/events/location.events.js';
import { PUBLIC_PAGE_LIST_CACHE_QUEUE } from '../constants/channel-membership.constants.js';
import { BookingPagesService } from '../services/booking-pages.service.js';

/**
 * The public list of pages (sitemap) carries the booking address of each location, so a renamed
 * or deleted location drops the cached list. Dropping it again changes nothing.
 */
@Injectable()
@DomainEventSubscriber(PUBLIC_PAGE_LIST_CACHE_QUEUE)
export class PublicPageListCacheSubscriber {
  constructor(private readonly pages: BookingPagesService) {}

  @OnDomainEvent(LocationUpdated, LocationDeleted)
  async onLocationChanged(): Promise<void> {
    await this.pages.invalidatePublicList();
  }
}
