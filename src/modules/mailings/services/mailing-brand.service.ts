import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { BookingPageLinksService } from '../../booking-channels/services/booking-page-links.service.js';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { LocationService } from '../../location/services/location.service.js';
import { MAILING_FREQUENCY_DEFAULT } from '../constants/mailing.constants.js';
import { MailingBrandContext } from '../interfaces/mailing-brand-context.interface.js';

const FALLBACK_TIMEZONE = 'UTC';
const FALLBACK_CURRENCY = 'BYN';

/** The brand as mailings see it: active locations with their SMS and booking page, and the settings. */
@Injectable()
export class MailingBrandService {
  constructor(
    private readonly db: DatabaseService,
    private readonly locations: LocationService,
    private readonly notifications: ClientNotificationsFacade,
    private readonly links: BookingPageLinksService,
  ) {}

  async context(brandId: string): Promise<MailingBrandContext> {
    const rows = await this.locations.listByBrand(brandId);
    const ids = rows.map((row) => row.id);
    const [ready, pages] = await Promise.all([
      Promise.all(ids.map((id) => this.notifications.smsReady(id))),
      this.links.pathsByLocation(ids),
    ]);
    const locations = rows.map((row, index) => ({
      id: row.id,
      name: row.name,
      timezone: row.timezone,
      currency: row.currency,
      smsReady: ready[index],
      page: pages.get(row.id) ?? null,
    }));
    return {
      brandId,
      locations,
      timezone: locations[0]?.timezone ?? FALLBACK_TIMEZONE,
      currency: locations[0]?.currency ?? FALLBACK_CURRENCY,
    };
  }

  /** «Не чаще раза в N дней» of the brand; the default without a settings row. */
  async frequencyDays(brandId: string, tx: Prisma.TransactionClient = this.db): Promise<number> {
    const row = await tx.mailingSettings.findUnique({
      where: { brandId },
      select: { frequencyDays: true },
    });
    return row?.frequencyDays ?? MAILING_FREQUENCY_DEFAULT;
  }
}
