import { Injectable } from '@nestjs/common';
import { Claim } from '../../access/enums/claim.enum.js';
import {
  assertPermission,
  hasPermission,
} from '../../access/utils/assert-permission.js';
import { Write } from '../../access/utils/permission.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { WaitingQuestions } from '../../client-bot-conversations/services/waiting-questions.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { TelegramRequestCardsService } from '../../staff-notifications/services/telegram-request-cards.service.js';
import { TelegramChatAccess } from '../../telegram/services/telegram-chat-access.service.js';
import { TeamBotAttentionKind } from '../enums/team-bot-attention-kind.enum.js';
import { TeamBotAttention } from '../interfaces/team-bot-attention.interface.js';

/** «Ответить на заявки · 2» and «Вопросы клиентов · 1» of the bot: the number on a button is the number of cards. */
@Injectable()
export class TeamBotAttentionService {
  constructor(
    private readonly locations: LocationService,
    private readonly requests: TelegramRequestCardsService,
    private readonly questions: WaitingQuestions,
    private readonly chat: TelegramChatAccess,
  ) {}

  /** Only the locations where something waits. */
  async read(
    brandId: string,
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<TeamBotAttention[]> {
    await this.chat.assertOpen(token, brandId, now);
    const locations = await this.locations.listByBrand(brandId);
    const ids = locations.map(({ id }) => id);
    const led = ids.filter((id) => leads(token, id));
    const questions = led.length
      ? await this.questions.find(led, token.sub)
      : [];
    const waiting = await Promise.all(
      ids
        .filter((id) => leads(token, id) || leadsOwn(token, id))
        .map(async (locationId) => ({
          locationId,
          requests: (await this.requests.waiting(locationId, null, token, now))
            .length,
          questions: questions.filter((row) => row.locationId === locationId)
            .length,
        })),
    );
    return waiting.filter((row) => row.requests + row.questions > 0);
  }

  async send(
    locationId: string,
    kind: TeamBotAttentionKind,
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<number> {
    if (kind === TeamBotAttentionKind.REQUESTS)
      return this.requests.send(locationId, null, token, now);
    assertPermission(token, Write(Claim.BOOKING), locationId);
    const { brandId } = await this.locations.findById(locationId);
    const linkId = await this.chat.linkId(token, brandId, now);
    return this.questions.send(
      { brandId, locationId },
      { userId: token.sub, linkId },
      now,
    );
  }
}

const leads = (token: TokenPayloadDto, locationId: string) =>
  hasPermission(token, Write(Claim.BOOKING), locationId);
const leadsOwn = (token: TokenPayloadDto, locationId: string) =>
  hasPermission(token, Write(Claim.BOOKING_OWN), locationId);
