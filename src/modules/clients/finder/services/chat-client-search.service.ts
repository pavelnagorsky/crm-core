import {
  ForbiddenException,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Location } from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import type { SlidingWindowStore } from '../../../../shared/rate-limit/interfaces/sliding-window-store.interface.js';
import { SLIDING_WINDOW_STORE } from '../../../../shared/rate-limit/sliding-window-store.token.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { canReadBrandClients } from '../../../access/utils/can-read-brand-clients.js';
import { hasGlobalPermission } from '../../../access/utils/has-global-permission.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { LocationService } from '../../../location/services/location.service.js';
import {
  FOUND_CLIENTS,
  SEARCHES_PER_DAY,
} from '../constants/client-finder.constants.js';
import { ChatClientSearch } from '../interfaces/chat-client-search.interface.js';
import { ClientFinderService } from './client-finder.service.js';
import { ClientPhoneAccessService } from './client-phone-access.service.js';

const DAY_MS = 24 * 60 * 60_000;

/** A client looked for in the chat of the team bot, with the limits of a day. */
@Injectable()
export class ChatClientSearchService {
  constructor(
    private readonly locations: LocationService,
    private readonly finder: ClientFinderService,
    private readonly phones: ClientPhoneAccessService,
    @Inject(SLIDING_WINDOW_STORE) private readonly store: SlidingWindowStore,
  ) {}

  /** 403 without the clients of the business, 429 when the searches or the whole numbers of the day are over. */
  async countSearch(
    brandId: string,
    query: string,
    token: TokenPayloadDto,
  ): Promise<void> {
    await this.allowedReach(brandId, query, token);
  }

  /** The same refusals. */
  async find(
    brandId: string,
    query: string,
    token: TokenPayloadDto,
    now: Date,
  ): Promise<ChatClientSearch> {
    const reach = await this.allowedReach(brandId, query, token);
    const locations = await this.locationsOf(brandId, token);
    const timezone = locations[0]?.timezone ?? 'UTC';
    const { items, totalItems } = await this.finder.find({
      brandId,
      query,
      reach,
      locationIds: locations.map(({ id }) => id),
      timezone,
      now,
      page: 1,
      pageSize: FOUND_CLIENTS,
    });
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
      locations,
    };
  }

  private async allowedReach(
    brandId: string,
    query: string,
    token: TokenPayloadDto,
  ) {
    if (!canReadBrandClients(token, brandId)) throw new ForbiddenException();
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
    return reach;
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
}
