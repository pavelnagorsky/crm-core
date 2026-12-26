import { Injectable } from '@nestjs/common';
import { DurationMode, ServiceKind, StaffKind } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { durationText } from '../../../shared/time/duration-text.js';
import { BookingPriceRange } from '../../bookings/interfaces/booking-price-range.interface.js';
import { BookingSetup } from '../../bookings/interfaces/booking-setup.interface.js';
import { BookingSetupService } from '../../bookings/services/setup/booking-setup.service.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { BotPlace } from '../../client-bot-booking/interfaces/bot-place.interface.js';
import { ClientBotSettingsService } from '../../client-bot/services/client-bot-settings.service.js';
import { LocationHoursService } from '../../location/hours/services/location-hours.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { LISTED_DAYS } from '../constants/dialog-limits.constants.js';
import { SalonFacts } from '../interfaces/salon-facts.interface.js';
import { SalonMaster } from '../interfaces/salon-master.interface.js';
import { SalonService } from '../interfaces/salon-service.interface.js';
import { refsOf } from '../rules/refs.js';

/** What the AI knows of a location: the same setup the booking page is drawn from, so the two never disagree. */
@Injectable()
export class SalonFactsService {
  constructor(
    private readonly setups: BookingSetupService,
    private readonly locations: LocationService,
    private readonly hours: LocationHoursService,
    private readonly brands: BrandService,
    private readonly settings: ClientBotSettingsService,
  ) {}

  /** `places`: all the locations the bot books in. */
  async of(
    place: BotPlace,
    places: readonly BotPlace[],
    now: Date,
  ): Promise<SalonFacts> {
    const [setup, location, hours, salon, { about }] = await Promise.all([
      this.setups.getBookingSetup(place.id),
      this.locations.getBookingSettings(place.id),
      this.hours.read(place.id),
      this.brands.findName(place.brandId),
      this.settings.of(place.brandId),
    ]);
    const today = TimeUtils.zonedDateStr(now, place.timezone);
    return {
      hasHours: await this.hours.hasHoursFrom(place.id, today),
      salon: salon ?? place.name,
      place,
      others: places.filter(({ id }) => id !== place.id),
      services: servicesOf(setup, place.currency),
      masters: place.showStaff ? mastersOf(setup) : [],
      promotions: setup.promotions.map((promotion) => ({
        name: promotion.publicName,
        about: promotion.publicDescription,
        conditions: promotion.conditions,
      })),
      days: this.hours
        .byDate(hours, today, TimeUtils.addDaysStr(today, LISTED_DAYS - 1))
        .map(({ date, day }) => ({
          day: date,
          hours:
            day &&
            `${TimeUtils.minutesToHHmm(day.openMinute)}-${TimeUtils.minutesToHHmm(day.closeMinute)}`,
        })),
      today,
      lastDay: TimeUtils.addDaysStr(
        today,
        location.advanceBookingWindowDays - 1,
      ),
      changeRule: location.clientChangeNoticeMinutes
        ? `Перенести или отменить запись можно не позже чем за ${durationText(location.clientChangeNoticeMinutes)} до начала.`
        : 'Перенести или отменить запись можно до её начала.',
      about,
    };
  }
}

function servicesOf(
  { catalog, prices }: BookingSetup,
  currency: string,
): SalonService[] {
  const categories = new Map(
    catalog.categories.map(({ id, name }) => [id, name]),
  );
  const categoryOf = (id: string | null) => (id && categories.get(id)) || null;
  const serviceRefs = refsOf(
    catalog.services.map(({ id }) => id),
    's',
  );
  const bundleRefs = refsOf(
    catalog.bundles.map(({ id }) => id),
    'b',
  );
  return [
    ...catalog.services.map((service) => {
      const isHourly = service.durationMode === DurationMode.RANGE;
      const { durationMinMinutes: min, durationMaxMinutes: max } = service;
      const step = service.durationStepMinutes;
      const price = priceText(prices.services.get(service.id), currency);
      return {
        ref: serviceRefs.get(service.id)!,
        id: service.id,
        isBundle: false,
        isGroup: service.kind === ServiceKind.GROUP,
        title: service.title,
        category: categoryOf(service.categoryId),
        description: service.description,
        price: isHourly ? `${price} в час` : price,
        minutes: isHourly ? null : service.durationMinutes,
        hourly: isHourly && min && max && step ? { min, max, step } : null,
      };
    }),
    ...catalog.bundles.map((bundle) => ({
      ref: bundleRefs.get(bundle.id)!,
      id: bundle.id,
      isBundle: true,
      isGroup: false,
      title: bundle.title,
      category: categoryOf(bundle.categoryId),
      description: [
        bundle.description,
        `Входит: ${bundle.items.map(({ service }) => service.title).join(', ')}.`,
      ]
        .filter(Boolean)
        .join(' '),
      price: priceText(prices.bundles.get(bundle.id), currency),
      minutes: null,
      hourly: null,
    })),
  ];
}

function mastersOf({ staff }: BookingSetup): SalonMaster[] {
  const people = staff.filter(({ kind }) => kind === StaffKind.PERSON);
  const refs = refsOf(
    people.map(({ id }) => id),
    'm',
  );
  return people.map(({ id, name, roleTitle, description, staffServices }) => ({
    ref: refs.get(id)!,
    id,
    name,
    role: roleTitle,
    about: description,
    serviceIds: new Set(staffServices.map(({ serviceId }) => serviceId)),
  }));
}

function priceText(
  range: BookingPriceRange | undefined,
  currency: string,
): string {
  if (!range) return 'цену скажет администратор';
  const { priceFrom, priceTo } = range;
  const money = (value: typeof priceFrom) =>
    MoneyUtils.formatCurrencyShort(MoneyUtils.format(value), currency);
  return priceFrom.equals(priceTo)
    ? money(priceFrom)
    : `от ${money(priceFrom)} до ${money(priceTo)}`;
}
