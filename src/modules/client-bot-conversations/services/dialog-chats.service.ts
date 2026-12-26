import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { PaginatedResult } from '../../../shared/interfaces/paginated-result.interface.js';
import {
  isPhoneSearchable,
  phoneSearchPatterns,
} from '../../../shared/phone/phone-search-patterns.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { ClientDialogSearchRequestDto } from '../dto/client-dialog-search-request.dto.js';
import { ClientDialogFilter } from '../enums/client-dialog-filter.enum.js';
import { DialogChat } from '../interfaces/dialog-chat.type.js';
import {
  DIALOG_CHAT_INCLUDE,
  dialogsOf,
  waitingAt,
} from '../rules/dialog-where.js';

/**
 * Which chats a location sees. The chats belong to `client-bot`, yet the query stays here, in one piece: the open
 * question of this module decides what is seen and what goes first, so without the join the list could not be paged.
 */
@Injectable()
export class DialogChats {
  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
  ) {}

  /** Those who wait for an answer of the location go first, then the rest; among equal ones - the last to write. */
  async search(
    brandId: string,
    locationId: string,
    { filter, search, page, pageSize }: ClientDialogSearchRequestDto,
  ): Promise<PaginatedResult<DialogChat>> {
    const seen = [
      dialogsOf(brandId, locationId),
      await this.matching(brandId, search),
    ];
    const waiting = {
      AND: [...seen, { conversations: { some: waitingAt(locationId) } }],
    };
    const rest = {
      AND: [...seen, { conversations: { none: waitingAt(locationId) } }],
    };
    const [waitingItems, restItems] = await Promise.all([
      this.db.clientBotChat.count({ where: waiting }),
      filter === ClientDialogFilter.WAITING
        ? 0
        : this.db.clientBotChat.count({ where: rest }),
    ]);
    // The second list goes on where the first one ends, on the same page too.
    const skip = (page - 1) * pageSize;
    const first = await this.part(waiting, skip, waitingItems, pageSize);
    const second = await this.part(
      rest,
      Math.max(skip - waitingItems, 0),
      restItems,
      pageSize - first.length,
    );
    return {
      items: [...first, ...second],
      totalItems: waitingItems + restItems,
    };
  }

  countWaiting(brandId: string, locationId: string): Promise<number> {
    return this.db.clientBotChat.count({
      where: {
        AND: [
          dialogsOf(brandId, locationId),
          { conversations: { some: waitingAt(locationId) } },
        ],
      },
    });
  }

  /** Null: the location does not see this chat. */
  find(
    brandId: string,
    locationId: string,
    chatId: string,
  ): Promise<DialogChat | null> {
    return this.db.clientBotChat.findFirst({
      where: { AND: [{ id: chatId }, dialogsOf(brandId, locationId)] },
      include: DIALOG_CHAT_INCLUDE,
    });
  }

  async isSeen(
    brandId: string,
    locationId: string,
    chatId: string,
  ): Promise<boolean> {
    const count = await this.db.clientBotChat.count({
      where: { AND: [{ id: chatId }, dialogsOf(brandId, locationId)] },
    });
    return count > 0;
  }

  /** One list of the two; nothing is asked past its end. */
  private async part(
    where: Prisma.ClientBotChatWhereInput,
    skip: number,
    total: number,
    take: number,
  ): Promise<DialogChat[]> {
    if (skip >= total || take <= 0) return [];
    return this.db.clientBotChat.findMany({
      where,
      include: DIALOG_CHAT_INCLUDE,
      orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
  }

  /** By the name in Telegram, the name of the client and the phone. */
  private async matching(
    brandId: string,
    search: string | undefined,
  ): Promise<Prisma.ClientBotChatWhereInput> {
    const text = search?.trim();
    if (!text) return {};
    const digits = text.replace(/\D/g, '');
    const clients = await this.clients.findByName(brandId, text);
    return {
      OR: [
        { name: { contains: text, mode: 'insensitive' } },
        {
          phone: {
            OR: [
              { phone: { in: clients.map(({ phone }) => phone) } },
              { clientId: { in: clients.map(({ id }) => id) } },
              ...(isPhoneSearchable(digits)
                ? [
                    {
                      phone: {
                        contains: phoneSearchPatterns(digits).significant,
                      },
                    },
                  ]
                : []),
            ],
          },
        },
      ],
    };
  }
}
