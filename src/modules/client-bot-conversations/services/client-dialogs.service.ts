import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ClientBotConversation,
  ClientBotConversationStatus,
} from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { PaginatedResult } from '../../../shared/interfaces/paginated-result.interface.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ClientBotHistory } from '../../client-bot/services/client-bot-history.service.js';
import { ClientBots } from '../../client-bot/services/client-bots.service.js';
import { ClientBotPhotos } from '../../client-bot/services/client-bot-photos.service.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { ClientDialogSearchRequestDto } from '../dto/client-dialog-search-request.dto.js';
import { ClientDialogConversation } from '../interfaces/client-dialog-conversation.interface.js';
import { ClientDialogDetails } from '../interfaces/client-dialog-details.interface.js';
import { ClientDialogPage } from '../interfaces/client-dialog-page.interface.js';
import { ClientDialogsSummary } from '../interfaces/client-dialogs-summary.interface.js';
import { ClientDialog } from '../interfaces/client-dialog.interface.js';
import { DialogChat } from '../interfaces/dialog-chat.type.js';
import { isLed } from '../rules/conversation-rules.js';
import { unreachableBy } from '../rules/unreachable.js';
import { DialogChats } from './dialog-chats.service.js';
import { DialogGuests } from './dialog-guests.service.js';
import { StaffNames } from './staff-names.service.js';
import { WorkSchedules } from './work-schedules.service.js';

const { HUMAN, WAITING } = ClientBotConversationStatus;

const MESSAGES_PER_PAGE = 50;

/** Chats of the bot as a location of the business sees them in the cabinet. */
@Injectable()
export class ClientDialogs {
  constructor(
    private readonly chats: DialogChats,
    private readonly history: ClientBotHistory,
    private readonly locations: LocationService,
    private readonly schedules: WorkSchedules,
    private readonly clients: ClientsService,
    private readonly guests: DialogGuests,
    private readonly names: StaffNames,
    private readonly photos: ClientBotPhotos,
    private readonly bots: ClientBots,
  ) {}

  async search(
    locationId: string,
    request: ClientDialogSearchRequestDto,
  ): Promise<PaginatedResult<ClientDialog>> {
    const { brandId } = await this.locations.findById(locationId);
    const { items, totalItems } = await this.chats.search(
      brandId,
      locationId,
      request,
    );
    return { items: await this.describe(brandId, items), totalItems };
  }

  /** Asked by every screen of the cabinet. */
  async summary(locationId: string): Promise<ClientDialogsSummary> {
    const { brandId } = await this.locations.findById(locationId);
    const bot = await this.bots.opened(brandId);
    return {
      botUsername: bot?.username ?? null,
      waitingCount: bot
        ? await this.chats.countWaiting(brandId, locationId)
        : 0,
    };
  }

  async find(
    locationId: string,
    chatId: string,
    now = new Date(),
  ): Promise<ClientDialogDetails> {
    const { brandId } = await this.locations.findById(locationId);
    const row = await this.chats.find(brandId, locationId, chatId);
    if (!row) throw notFound();
    const [[dialog], { bookedAt }] = await Promise.all([
      this.describe(brandId, [row], now),
      this.guests.of(row, now),
    ]);
    return { ...dialog, bookedAt, unreachable: unreachableBy(row) };
  }

  /** From new to old; `before` is the oldest message shown already. */
  async messages(
    locationId: string,
    chatId: string,
    before?: string,
  ): Promise<ClientDialogPage> {
    await this.assertVisible(locationId, chatId);
    const rows = await this.history.page(chatId, before, MESSAGES_PER_PAGE + 1);
    const items = rows.slice(0, MESSAGES_PER_PAGE);
    return {
      items,
      hasMore: rows.length > MESSAGES_PER_PAGE,
      staffNames: await this.names.byId(
        items.flatMap(({ staffUserId }) => staffUserId ?? []),
      ),
    };
  }

  async photoUrl(
    locationId: string,
    chatId: string,
    messageId: string,
  ): Promise<string> {
    await this.assertVisible(locationId, chatId);
    const photoKey = await this.history.photoKey(chatId, messageId);
    if (!photoKey) throw notFound();
    return this.photos.url(photoKey);
  }

  async savePhoto(
    locationId: string,
    chatId: string,
    bytes: Buffer | undefined,
  ): Promise<string> {
    const { chat } = await this.find(locationId, chatId);
    return this.photos.save(chat.botId, bytes ?? Buffer.alloc(0));
  }

  /** Only a picture saved for the bot of this chat goes to it. */
  photoKeyOf({ botId }: { botId: string }, photoId: string): string {
    if (!this.photos.isOf(botId, photoId)) throw notFound();
    return photoId;
  }

  private async assertVisible(
    locationId: string,
    chatId: string,
  ): Promise<void> {
    const { brandId } = await this.locations.findById(locationId);
    if (!(await this.chats.isSeen(brandId, locationId, chatId)))
      throw notFound();
  }

  private async describe(
    brandId: string,
    rows: DialogChat[],
    now = new Date(),
  ): Promise<ClientDialog[]> {
    const phones = rows.flatMap(({ phone }) => phone ?? []);
    const [linked, byPhone, lastMessages, conversations] = await Promise.all([
      this.clients.contactsInBrand(
        brandId,
        phones.flatMap(({ clientId }) => clientId ?? []),
      ),
      this.clients.contactsByPhone(
        brandId,
        phones.map(({ phone }) => phone),
      ),
      this.history.lastByChat(
        rows.map(({ id }) => id),
        rows.flatMap(({ conversations }) =>
          conversations
            .filter(({ status }) => status === WAITING)
            .map(({ chatId }) => chatId),
        ),
      ),
      this.conversationsOf(
        rows.flatMap(({ conversations }) => conversations),
        now,
      ),
    ]);
    return rows.map((chat) => {
      const tied = linked.get(chat.phone?.clientId ?? '');
      return {
        chat,
        phone: chat.phone?.phone ?? null,
        client: tied ?? byPhone.get(chat.phone?.phone ?? '') ?? null,
        isClientLinked: !!tied,
        lastMessage: lastMessages.get(chat.id) ?? null,
        conversation: conversations.get(chat.id) ?? null,
      };
    });
  }

  private async conversationsOf(
    rows: ClientBotConversation[],
    now: Date,
  ): Promise<Map<string, ClientDialogConversation>> {
    const [names, schedules] = await Promise.all([
      this.names.byId(rows.flatMap(({ staffUserId }) => staffUserId ?? [])),
      this.schedules.byLocation(
        rows
          .filter(({ status }) => status === HUMAN)
          .map(({ locationId }) => locationId),
      ),
    ]);
    return new Map(
      rows.map((row) => {
        const schedule = schedules.get(row.locationId);
        return [
          row.chatId,
          {
            row,
            staffName: names.get(row.staffUserId ?? '') ?? null,
            isLed: !!schedule && isLed(row, schedule, now),
          },
        ];
      }),
    );
  }
}

function notFound(): AppException {
  return new AppException(
    ErrorCode.CLIENT_DIALOG_NOT_FOUND,
    HttpStatus.NOT_FOUND,
  );
}
