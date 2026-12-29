import { Injectable } from '@nestjs/common';
import { ToolContext } from '../../assistant-tools/interfaces/tool-context.interface.js';
import { OpenedRecordText } from '../../assistant-tools/services/opened-record-text.service.js';
import { AssistantTelegramService } from '../telegram/assistant-telegram.service.js';

/** What the person opened in the chat last, for «перенеси её» and «а в этот день?». */
@Injectable()
export class AssistantOpenedService {
  constructor(
    private readonly telegram: AssistantTelegramService,
    private readonly records: OpenedRecordText,
  ) {}

  /** For the prompt; null: nothing, long ago or in another business. */
  async line(
    brandId: string,
    ctx: ToolContext,
    /** When the AI answered last. */
    answeredAt: Date | null,
  ): Promise<string | null> {
    const opened = await this.telegram.lastOpened(ctx.user.sub, ctx.now);
    if (!opened || opened.brandId !== brandId) return null;
    const minutes = Math.max(
      1,
      Math.round((ctx.now.getTime() - opened.at.getTime()) / 60_000),
    );
    const order =
      answeredAt && opened.at > answeredAt ? ', после твоего ответа' : '';
    const head = `Последнее, что человек открыл здесь кнопкой, ${minutes} мин назад${order}`;
    const { bookingId, locationId, clientId } = opened;
    if (opened.day)
      return `${head}: день ${opened.day}${locationId ? ` [location_id=${locationId}]` : ''}`;
    if (bookingId && locationId) {
      const line = await this.records.booking(locationId, bookingId, ctx);
      return line && `${head}: запись ${line} [location_id=${locationId}]`;
    }
    const line =
      clientId && (await this.records.client(brandId, clientId, ctx));
    return line ? `${head}: клиент ${line}` : null;
  }
}
