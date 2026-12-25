import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ITelegramConfig } from '../../../config/interfaces/telegram-config.interface.js';

/** Keys and addresses of the bot. None of them: the feature is off. Some: a mistake that must not look like «off». */
@Injectable()
export class TelegramSettings {
  readonly config: Required<ITelegramConfig> | null;

  constructor(config: ConfigService) {
    const { botKey, outboxKey, outboxUrl, botUsername } =
      config.get<ITelegramConfig>('telegram') ?? {};
    const missing = Object.entries({
      TELEGRAM_BOT_KEY: botKey,
      BOT_OUTBOX_KEY: outboxKey,
      BOT_OUTBOX_URL: outboxUrl,
      TELEGRAM_BOT_USERNAME: botUsername,
    }).flatMap(([name, value]) => (value ? [] : [name]));
    if (missing.length > 0 && missing.length < 4)
      throw new Error(
        `the Telegram bot is not set up: no ${missing.join(', ')}`,
      );
    this.config =
      botKey && outboxKey && outboxUrl && botUsername
        ? { botKey, outboxKey, outboxUrl, botUsername }
        : null;
    // One leaked key must not open both sides. The bot itself checks how long they are.
    if (this.config && botKey === outboxKey)
      throw new Error('BOT_OUTBOX_KEY must differ from TELEGRAM_BOT_KEY');
  }

  get enabled(): boolean {
    return this.config !== null;
  }
}
