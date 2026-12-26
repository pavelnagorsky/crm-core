import { Injectable } from '@nestjs/common';
import { ClientBotMessage } from '@prisma/client';
import { ClientBotChatWithBot } from '../../../client-bot/interfaces/client-bot-chat-with-bot.type.js';
import { ClientBotScreenBuilder } from '../../../client-bot/interfaces/client-bot-screen-builder.interface.js';
import { ClientScreen } from '../../../client-bot/interfaces/client-screen.interface.js';
import { ClientBotRegistry } from '../../../client-bot/services/client-bot-registry.service.js';
import { SeriesNoticeReader } from '../../services/series-notice-reader.service.js';
import { SmsLocationService } from '../../services/sms-location.service.js';
import { SERIES_MESSAGE_KINDS } from '../constants/series-message-kinds.constants.js';
import { seriesScreen } from '../rules/series-screen.js';

/** The words of a message about a series, from the series as it is when the message goes. */
@Injectable()
export class SeriesMessageBuilder implements ClientBotScreenBuilder {
  readonly kinds = Object.values(SERIES_MESSAGE_KINDS);
  readonly isNotice = true;

  constructor(
    private readonly reader: SeriesNoticeReader,
    private readonly locations: SmsLocationService,
    registry: ClientBotRegistry,
  ) {
    registry.addBuilder(this);
  }

  async build(
    message: ClientBotMessage,
    _chat: ClientBotChatWithBot,
    now: Date,
  ): Promise<ClientScreen | null> {
    const notice = await this.reader.ofMessage(message);
    if (!notice) return null;
    const { timezone, terms } = await this.locations.profile(notice.locationId);
    return seriesScreen(notice, { timezone, person: terms.person }, now);
  }
}
