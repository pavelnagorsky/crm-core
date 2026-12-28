import { Module } from '@nestjs/common';
import { TelegramUsageService } from './services/telegram-usage.service.js';

/** Apart from `TelegramModule`, which carries the whole bot. */
@Module({
  providers: [TelegramUsageService],
  exports: [TelegramUsageService],
})
export class TelegramDirectoryModule {}
