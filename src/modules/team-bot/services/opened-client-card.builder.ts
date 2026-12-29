import { Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import {
  Client,
  Location,
  TeamBookingDraft,
  TelegramCard,
} from '@prisma/client';
import { russianPlural } from '../../../shared/i18n/russian-plural.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { dateTimeText, dayText } from '../../../shared/time/date-text.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { AccessService } from '../../access/services/access.service.js';
import { hasPermission } from '../../access/utils/assert-permission.js';
import { canBookIn } from '../../access/utils/can-book-in.js';
import { canReadBrandClients } from '../../access/utils/can-read-brand-clients.js';
import { Read } from '../../access/utils/permission.js';
import { BookingDraftRows } from '../../team-bot-booking/services/booking-draft-rows.service.js';
import { BookingWithItems } from '../../bookings/interfaces/booking-with-items.interface.js';
import { ClientBookingSummary } from '../../bookings/interfaces/client-booking-summary.interface.js';
import { ClientBookingVisit } from '../../bookings/interfaces/client-booking-visit.interface.js';
import { BookingAccessService } from '../../bookings/services/booking-access.service.js';
import { BookingHistoryReadService } from '../../bookings/services/read/booking-history-read.service.js';
import { ClientFinderService } from '../../clients/finder/services/client-finder.service.js';
import { ClientPhoneAccessService } from '../../clients/finder/services/client-phone-access.service.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { staffPrincipal } from '../../staff-notifications/rules/staff-principal.rules.js';
import { noShowsText } from '../../staff-notifications/rules/client-visits-text.rules.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { TelegramCardBuilder } from '../../telegram/interfaces/telegram-card-builder.interface.js';
import { TelegramClientScreen } from '../../telegram/interfaces/telegram-client-screen.interface.js';
import { TelegramScreen } from '../../telegram/interfaces/telegram-screen.type.js';
import { TelegramCabinetLinks } from '../../telegram/services/telegram-cabinet-links.service.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';

/**
 * A client the person opened. One already in the chat always gets a view: without the name, the number and the notes
 * when the person does not see clients of the business any more.
 */
@Injectable()
export class OpenedClientCardBuilder
  implements TelegramCardBuilder, OnModuleInit
{
  constructor(
    private readonly cards: TelegramCardsService,
    private readonly access: AccessService,
    private readonly bookings: BookingAccessService,
    private readonly history: BookingHistoryReadService,
    private readonly clients: ClientsService,
    private readonly finder: ClientFinderService,
    private readonly phones: ClientPhoneAccessService,
    private readonly locations: LocationService,
    private readonly pages: TelegramCabinetLinks,
    private readonly drafts: BookingDraftRows,
  ) {}

  onModuleInit(): void {
    this.cards.registerBuilder(TelegramCardKind.CLIENT, this);
  }

  /** Checked when it was opened; a number of a client must go from the chat of a closed business too. */
  sendsWhenClosed(): boolean {
    return true;
  }

  withdrawn({ id, brandId }: TelegramCard): TelegramScreen {
    return { kind: 'client', data: gone(id, brandId) };
  }

  async build(
    { id, linkId, brandId, sourceId }: TelegramCard,
    userId: string,
    now: Date,
  ): Promise<TelegramScreen> {
    // Past the cache: the message stays with the person when their access is gone.
    const user = await this.access.freshUserAccess(userId);
    const reader = user && staffPrincipal(userId, user);
    const [client, locations] = await Promise.all([
      this.clientOf(brandId, sourceId!),
      this.locations.listByBrand(brandId),
    ]);
    if (
      !reader ||
      !client ||
      !locations.length ||
      !canReadBrandClients(reader, brandId)
    )
      return { kind: 'client', data: gone(id, brandId) };
    const [summary, phone] = await Promise.all([
      this.history.clientSummary(locations[0].id, client.id, now),
      this.finder.phone(client.id, await this.phones.reach(reader, brandId)),
    ]);
    const bookable = locations
      .filter((location) => canBookIn(reader, location.id))
      .map((location) => location.id);
    const waiting = await this.drafts.findWithoutClient(linkId, bookable, now);
    const draft = isAhead(waiting, locations, now) ? waiting : null;
    const { upcoming, lastVisit } = summary;
    const opens =
      upcoming && (await this.bookings.canRead(reader, upcoming.booking));
    return {
      kind: 'client',
      data: {
        id,
        brand: brandId,
        client: client.id,
        name: `${client.firstName} ${client.lastName}`.trim() || 'Без имени',
        phone,
        lines: [
          client.bannedAt && 'В чёрном списке',
          upcoming &&
            `Ближайшая запись: ${visitText(upcoming, locations, now, dateTimeText)}`,
          lastVisit &&
            `Последний визит: ${visitText(lastVisit, locations, now, dayText)}`,
          countsText(summary),
        ].filter((line): line is string => !!line),
        note: client.notes?.trim() || null,
        booking: opens ? upcoming.booking.id : null,
        canBook: bookable.length > 0,
        draft: draft && { id: draft.id, day: draft.day!, time: draft.time },
        url: hasPermission(reader, Read(Claim.CLIENT), brandId)
          ? this.pages.client(brandId, client.id)
          : null,
      },
    };
  }

  /** Null: deleted, or joined with another client. */
  private async clientOf(brandId: string, id: string): Promise<Client | null> {
    try {
      return await this.clients.findInBrand(brandId, id);
    } catch (error) {
      if (error instanceof NotFoundException) return null;
      throw error;
    }
  }
}

function countsText({ visits, noShows }: ClientBookingSummary): string {
  return [
    visits
      ? `${visits} ${russianPlural(visits, 'визит', 'визита', 'визитов')}`
      : 'Визитов ещё не было',
    noShowsText(noShows),
  ]
    .filter(Boolean)
    .join(', ');
}

/** «5 января, 14:00, Маникюр, Ольга»; with the location when the business has several. */
function visitText(
  { booking, bundleTitle }: ClientBookingVisit,
  locations: Location[],
  now: Date,
  at: (date: Date, timezone: string, now: Date) => string,
): string {
  const location = locations.find(({ id }) => id === booking.locationId);
  return [
    at(booking.startAt, (location ?? locations[0]).timezone, now),
    bundleTitle ?? namesOf(booking, 'serviceTitle'),
    namesOf(booking, 'staffName'),
    locations.length > 1 && location?.name,
  ]
    .filter(Boolean)
    .join(', ');
}

function namesOf(
  { items }: BookingWithItems,
  field: 'serviceTitle' | 'staffName',
): string {
  return [...new Set(items.map((item) => item[field]))].join(', ');
}

/** The day, and the time when it is chosen, have not passed. */
function isAhead(
  draft: TeamBookingDraft | null,
  locations: Location[],
  now: Date,
): boolean {
  const location = locations.find(({ id }) => id === draft?.locationId);
  if (!draft?.day || !location) return false;
  const last = `${draft.day}T${draft.time ?? '23:59'}:00`;
  return TimeUtils.localToUtc(last, location.timezone) > now;
}

/** Nothing of the client is left. */
function gone(id: string, brand: string): TelegramClientScreen {
  return {
    id,
    brand,
    client: null,
    name: 'Клиент недоступен',
    phone: null,
    lines: [],
    note: null,
    booking: null,
    canBook: false,
    draft: null,
    url: null,
  };
}
