import { Injectable } from '@nestjs/common';
import { Claim } from '../../access/enums/claim.enum.js';
import { hasPermission } from '../../access/utils/assert-permission.js';
import { Write } from '../../access/utils/permission.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { ClientBotChats } from '../../client-bot/services/client-bot-chats.service.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { ClientBotConnection } from '../interfaces/client-bot-connection.interface.js';
import { ConversationStore } from './conversation-store.service.js';

/** «Telegram» of the client card: the way from the client to their chat. */
@Injectable()
export class ClientBotConnections {
  constructor(
    private readonly chats: ClientBotChats,
    private readonly store: ConversationStore,
    private readonly clients: ClientsService,
    private readonly locations: LocationService,
  ) {}

  /** Null: the client is not in the bot, or the reader leads no location that sees the chat. */
  async of(
    brandId: string,
    clientId: string,
    reader: TokenPayloadDto,
  ): Promise<ClientBotConnection | null> {
    const { phone } = await this.clients.findInBrand(brandId, clientId);
    const led = (await this.locations.listByBrand(brandId))
      .map(({ id }) => id)
      .filter((id) => hasPermission(reader, Write(Claim.BOOKING), id));
    if (!led.length) return null;
    const chats = await this.chats.ofClient(brandId, { id: clientId, phone });
    const open = await this.store.openOf(chats.map(({ id }) => id));
    for (const { id, createdAt, locationId: chosen } of chats) {
      // The same locations as `dialogsOf`: of the open question, else the chosen one, else any.
      const only = open.get(id)?.locationId ?? chosen;
      const locationId = only ? led.find((own) => own === only) : led[0];
      if (locationId) return { chatId: id, locationId, connectedAt: createdAt };
    }
    return null;
  }
}
