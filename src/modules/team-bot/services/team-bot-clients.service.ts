import { ForbiddenException, Injectable } from '@nestjs/common';
import { Location, StaffStatus } from '@prisma/client';
import { addHours } from 'date-fns';
import regularExpressions from '../../../shared/regular-expressions.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { hasPermission } from '../../access/utils/assert-permission.js';
import { canReadBrandClients } from '../../access/utils/can-read-brand-clients.js';
import { Read } from '../../access/utils/permission.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { ChatClientSearchService } from '../../clients/finder/services/chat-client-search.service.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { StaffScope } from '../../staff/enums/staff-scope.enum.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { TelegramChatAccess } from '../../telegram/services/telegram-chat-access.service.js';
import { FOUND_STAFF } from '../constants/team-bot.constants.js';
import { OpenClientCardDto } from '../dto/open-client-card.dto.js';
import { TeamBotFound } from '../interfaces/team-bot-found.interface.js';

/** The person waits for the card now. */
const LIFETIME_HOURS = 1;

/** «Найти клиента» of the team bot. */
@Injectable()
export class TeamBotClientsService {
  constructor(
    private readonly search: ChatClientSearchService,
    private readonly clients: ClientsService,
    private readonly staff: StaffService,
    private readonly cards: TelegramCardsService,
    private readonly chat: TelegramChatAccess,
  ) {}

  async find(
    brandId: string,
    query: string,
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<TeamBotFound> {
    await this.chat.assertOpen(token, brandId, now);
    const { locations, ...found } = await this.search.find(
      brandId,
      query,
      token,
      now,
    );
    return { ...found, staff: await this.staffNamed(query, locations, token) };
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
