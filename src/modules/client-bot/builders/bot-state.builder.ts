import { Injectable } from '@nestjs/common';
import { ClientBotMessage, ClientBotStatus } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { BrandService } from '../../brand/services/brand.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { ClientBotMessageKind } from '../enums/client-bot-message-kind.enum.js';
import { ClientBotChatWithBot } from '../interfaces/client-bot-chat-with-bot.type.js';
import { ClientBotScreenBuilder } from '../interfaces/client-bot-screen-builder.interface.js';
import { ClientScreen } from '../interfaces/client-screen.interface.js';
import { answersClients } from '../rules/client-bot-state.js';
import { clientScreen, pageButton, urlButton } from '../rules/client-screen.js';
import { ClientBotLinks } from '../services/client-bot-links.service.js';
import { ClientBotRegistry } from '../services/client-bot-registry.service.js';

/** What a bot says when it does not book: not opened yet, stopped, or replaced by another one. */
@Injectable()
export class BotStateBuilder implements ClientBotScreenBuilder {
  readonly kinds = [
    ClientBotMessageKind.NOT_WORKING,
    ClientBotMessageKind.MOVED,
    ClientBotMessageKind.FAREWELL,
  ];

  constructor(
    private readonly db: DatabaseService,
    private readonly brands: BrandService,
    private readonly locations: LocationService,
    private readonly registry: ClientBotRegistry,
  ) {
    registry.addBuilder(this);
  }

  async build(
    message: ClientBotMessage,
    { bot }: ClientBotChatWithBot,
  ): Promise<ClientScreen | null> {
    const { brandId } = bot;
    // A deleted business has nothing to offer.
    if (!(await this.brands.findActiveIds([brandId])).has(brandId)) return null;
    if (message.kind === String(ClientBotMessageKind.MOVED)) {
      const next = await this.nextBotUrl(brandId);
      if (next) return this.moved(await this.brands.findName(brandId), next);
    }
    if (bot.status === ClientBotStatus.TESTING) return this.soon(brandId);
    return this.closed(brandId);
  }

  private moved(name: string | null, url: string): ClientScreen {
    return clientScreen({
      lines: [
        `Салон «${name}» переехал в новый бот. Откройте его и нажмите «Начать»: записи и напоминания теперь там.`,
      ],
      buttons: [[urlButton('Открыть новый бот', url, 'primary')]],
    });
  }

  private async soon(brandId: string): Promise<ClientScreen> {
    const pageUrl = await this.registry.openings.pageUrl(brandId);
    return clientScreen({
      lines: [
        pageUrl
          ? 'Бот скоро заработает. Пока выберите время на странице записи.'
          : 'Бот скоро заработает.',
      ],
      buttons: pageButtons(pageUrl),
    });
  }

  private async closed(brandId: string): Promise<ClientScreen> {
    const [pageUrl, locations] = await Promise.all([
      this.registry.openings.pageUrl(brandId),
      this.locations.listByBrand(brandId),
    ]);
    const phone = locations.find((location) => location.phone)?.phone ?? null;
    const ways = [
      pageUrl && 'на странице',
      phone && `по телефону ${phone}`,
    ].filter(Boolean);
    return clientScreen({
      lines: [
        [
          'Этот бот больше не работает.',
          ways.length && `Записаться можно ${ways.join(' или ')}.`,
        ]
          .filter(Boolean)
          .join(' '),
      ],
      notes: ['Ваши записи остались в салоне.'],
      buttons: pageButtons(pageUrl),
    });
  }

  private async nextBotUrl(brandId: string): Promise<string | null> {
    const next = await this.db.clientBot.findFirst({
      where: { brandId, status: ClientBotStatus.ACTIVE },
    });
    return next && answersClients(next)
      ? ClientBotLinks.botUrl(next.username)
      : null;
  }
}

function pageButtons(url: string | null) {
  return url ? [[pageButton('Записаться на странице', url, 'primary')]] : [];
}
