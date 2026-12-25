import { PickType } from '@nestjs/swagger';
import { TelegramContactDto } from './telegram-contact.dto.js';

export class BlockedTelegramDto extends PickType(TelegramContactDto, [
  'telegramUserId',
] as const) {}
