import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IClientBotConfig } from '../../../config/interfaces/client-bot-config.interface.js';
import { ITelegramConfig } from '../../../config/interfaces/telegram-config.interface.js';

/** Keys and addresses of the bots of salons. None of them: the feature is off. Some: a mistake that must not look like «off». */
@Injectable()
export class ClientBotConfig {
  readonly values:
    | (Required<IClientBotConfig> & {
        managedKey: string;
        managerUsername: string;
      })
    | null;

  constructor(config: ConfigService) {
    const { key, outboxKey, outboxUrl, tokensKey, managedUrl } =
      config.get<IClientBotConfig>('clientBot') ?? {};
    const team = config.get<ITelegramConfig>('telegram') ?? {};
    const own = {
      CLIENT_BOT_KEY: key,
      CLIENT_BOT_OUTBOX_KEY: outboxKey,
      CLIENT_BOT_OUTBOX_URL: outboxUrl,
      CLIENT_BOT_TOKENS_KEY: tokensKey,
      TEAM_BOT_MANAGED_URL: managedUrl,
    };
    if (!key || !outboxKey || !outboxUrl || !tokensKey || !managedUrl) {
      const missing = Object.entries(own).flatMap(([name, value]) =>
        value ? [] : [name],
      );
      if (missing.length < Object.keys(own).length)
        throw new Error(`client bots are not set up: no ${missing.join(', ')}`);
      this.values = null;
      return;
    }
    if (!team.outboxKey || !team.botUsername)
      throw new Error('client bots need the bot of the team: it creates them');
    // One leaked key must not open another side.
    const keys = [key, outboxKey, team.botKey, team.outboxKey];
    if (new Set(keys).size < keys.length)
      throw new Error(
        'CLIENT_BOT_KEY, CLIENT_BOT_OUTBOX_KEY and the keys of the team bot must differ',
      );
    this.values = {
      key,
      outboxKey,
      outboxUrl,
      tokensKey,
      managedUrl,
      managedKey: team.outboxKey,
      managerUsername: team.botUsername,
    };
  }

  get enabled(): boolean {
    return this.values !== null;
  }

  /** For what runs only with the feature on. */
  get required() {
    if (!this.values) throw new Error('client bots are not set up');
    return this.values;
  }
}
