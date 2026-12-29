import {
  ForbiddenException,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Location, StaffStatus } from '@prisma/client';
import { addHours } from 'date-fns';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import type { SlidingWindowStore } from '../../../shared/rate-limit/interfaces/sliding-window-store.interface.js';
import { SLIDING_WINDOW_STORE } from '../../../shared/rate-limit/sliding-window-store.token.js';
import regularExpressions from '../../../shared/regular-expressions.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { hasPermission } from '../../access/utils/assert-permission.js';
import { canReadBrandClients } from '../../access/utils/can-read-brand-clients.js';
import { hasGlobalPermission } from '../../access/utils/has-global-permission.js';
import { Read } from '../../access/utils/permission.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { ClientFinderService } from '../../clients/finder/services/client-finder.service.js';
import { ClientPhoneAccessService } from '../../clients/finder/services/client-phone-access.service.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { StaffScope } from '../../staff/enums/staff-scope.enum.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { TelegramChatAccess } from '../../telegram/services/telegram-chat-access.service.js';
import {
  FOUND_CLIENTS,
  FOUND_STAFF,
  SEARCHES_PER_DAY,
} from '../constants/team-bot.constants.js';
import { OpenClientCardDto } from '../dto/open-client-card.dto.js';
import { TeamBotFound } from '../interfaces/team-bot-found.interface.js';

const DAY_MS = 24 * 60 * 60_000;
/** The person waits for the card now. */
const LIFETIME_HOURS = 1;

/** «Найти клиента» of the team bot. */
@Injectable()
export class TeamBotClientsService {
  constructor(
    private readonly locations: LocationService,
    private readonly finder: ClientFinderService,
    private readonly phones: ClientPhoneAccessService,
    private readonly clients: ClientsService,
    private readonly staff: StaffService,
    private readonly cards: TelegramCardsService,
    private readonly chat: TelegramChatAccess,
    @Inject(SLIDING_WINDOW_STORE) private readonly store: SlidingWindowStore,
  ) {}

  async find(
    brandId: string,
    query: string,
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<TeamBotFound> {
    if (!canReadBrandClients(token, brandId)) throw new ForbiddenException();
    await this.chat.assertOpen(token, brandId, now);
    const reach = await this.phones.reach(token, brandId);
    if (
      !(await this.store.tryAcquire(
        `team-bot-client-search:${token.sub}`,
        SEARCHES_PER_DAY,
        DAY_MS,
      )) ||
      !(await this.phones.mayTry(token.sub, query, reach))
    )
      throw new AppException(
        ErrorCode.TOO_MANY_REQUESTS,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    const locations = await this.locationsOf(brandId, token);
    const timezone = locations[0]?.timezone ?? 'UTC';
    const [{ items, totalItems }, staff] = await Promise.all([
      this.finder.find({
        brandId,
        query,
        reach,
        locationIds: locations.map(({ id }) => id),
        timezone,
        now,
        page: 1,
        pageSize: FOUND_CLIENTS,
      }),
      this.staffNamed(query, locations, token),
    ]);
    return {
      clients: items.map((client) => ({
        id: client.id,
        name: `${client.firstName} ${client.lastName}`.trim() || 'Без имени',
        phone: client.phone,
        lastVisit:
          client.lastVisitAt &&
          TimeUtils.zonedDateStr(client.lastVisitAt, timezone),
      })),
      totalClients: totalItems,
      staff,
    };
  }

  /** 403 without the clients of the business, 404 for a client it does not have. */
  async open(
    clientId: string,
    { brandId, messageId }: OpenClientCardDto,
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<void> {
    if (!canReadBrandClients(token, brandId)) throw new ForbiddenException();
    await this.clients.findInBrand(brandId, clientId);
    await this.cards.open(
      {
        linkId: await this.chat.linkId(token, brandId, now),
        kind: TelegramCardKind.CLIENT,
        dedupeKey: null,
        brandId,
        locationId: null,
        bookingId: null,
        sourceId: clientId,
        payload: {},
        silent: true,
        sendAt: now,
        expiresAt: addHours(now, LIFETIME_HOURS),
      },
      messageId ?? null,
    );
  }

  private async locationsOf(
    brandId: string,
    { permissions, locationMemberships }: TokenPayloadDto,
  ): Promise<Location[]> {
    const locations = await this.locations.listByBrand(brandId);
    if (hasGlobalPermission(permissions)) return locations;
    const own = new Set(locationMemberships.map((row) => row.locationId));
    return locations.filter(({ id }) => own.has(id));
  }

  /** People whose name starts with the text, where the person sees the day of everyone. */
  private async staffNamed(
    query: string,
    locations: Location[],
    token: TokenPayloadDto,
  ): Promise<TeamBotFound['staff']> {
    const start = foldName(query);
    if (regularExpressions.phoneLike.test(start)) return [];
    const teams = await Promise.all(
      locations
        .filter(({ id }) => hasPermission(token, Read(Claim.BOOKING), id))
        .map(({ id }) => this.staff.listInLocation(id, StaffScope.PERFORMERS)),
    );
    return teams
      .flat()
      .filter(
        ({ name, status }) =>
          status === StaffStatus.ACTIVE &&
          ` ${foldName(name)}`.includes(` ${start}`),
      )
      .slice(0, FOUND_STAFF)
      .map(({ id, name, locationId }) => ({ id, name, locationId }));
  }
}

function foldName(name: string): string {
  return name.trim().toLowerCase().replaceAll('ё', 'е');
}
