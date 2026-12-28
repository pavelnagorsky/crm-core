import { Injectable } from '@nestjs/common';
import { ClientBotStateView } from '../interfaces/client-bot-state-view.interface.js';
import { ClientBotConfig } from './client-bot-config.service.js';
import { ClientBotRegistry } from './client-bot-registry.service.js';
import { ClientBotSettingsService } from './client-bot-settings.service.js';
import { ClientBots } from './client-bots.service.js';

@Injectable()
export class ClientBotStateService {
  constructor(
    private readonly config: ClientBotConfig,
    private readonly bots: ClientBots,
    private readonly settings: ClientBotSettingsService,
    private readonly registry: ClientBotRegistry,
  ) {}

  async of(brandId: string): Promise<ClientBotStateView | null> {
    if (!this.config.enabled) return null;
    const [bots, settings, missing] = await Promise.all([
      this.bots.live(brandId),
      this.settings.view(brandId),
      this.registry.openings.missing(brandId),
    ]);
    return { bots, settings, missing };
  }
}
