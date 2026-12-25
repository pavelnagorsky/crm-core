import { Injectable } from '@nestjs/common';
import { Location, ProductUnit, StaffNotification } from '@prisma/client';
import { LocaleService } from '../../../shared/i18n/locale.service.js';
import { locationTerms } from '../../location/terms/rules/location-terms.rules.js';
import { LocationService } from '../../location/services/location.service.js';
import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import { StaffNotificationData } from '../interfaces/staff-notification-data.type.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import { staffNotificationText } from '../texts/staff-notification.text.js';

type LocationWords = Pick<
  Location,
  'timezone' | 'businessType' | 'personTerm' | 'resourceTerm'
>;

/** The words of notifications in the zone and the terms of a location. */
@Injectable()
export class StaffNotificationTextService {
  constructor(
    private readonly locations: LocationService,
    private readonly locale: LocaleService,
  ) {}

  /** Texts of the bell rows by id, as of `now`. */
  async ofFeed(
    locationId: string,
    rows: StaffNotification[],
    now = new Date(),
  ): Promise<Map<string, TelegramCardText>> {
    if (!rows.length) return new Map();
    const context = this.context(
      await this.locations.findById(locationId),
      now,
    );
    return new Map(
      rows.map((row) => [
        row.id,
        staffNotificationText(row.payload as unknown as StaffNotificationData, {
          ...context,
          byClient: row.byClient,
          place: null,
        }),
      ]),
    );
  }

  context(
    location: LocationWords,
    now: Date,
  ): Omit<StaffNotificationTextContext, 'byClient' | 'place'> {
    const units = this.locale.get().productUnit;
    return {
      timezone: location.timezone,
      now,
      terms: locationTerms(location),
      units: Object.fromEntries(
        Object.values(ProductUnit).map((unit) => [unit, units[unit].short]),
      ) as Record<ProductUnit, string>,
    };
  }
}
