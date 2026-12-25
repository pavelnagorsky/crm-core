import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import { sameSecret } from '../../../shared/http/same-secret.js';
import { TelegramSettings } from '../services/telegram-settings.service.js';

/** Only the bot, by its key. nginx closes these addresses from outside, the key is checked anyway. */
@Injectable()
export class TelegramBotKeyGuard implements CanActivate {
  constructor(private readonly settings: TelegramSettings) {}

  canActivate(context: ExecutionContext): boolean {
    const { config } = this.settings;
    if (!config) throw new NotFoundException();
    const request = context.switchToHttp().getRequest<Request>();
    if (!sameSecret(request.headers['x-bot-key'], config.botKey))
      throw new UnauthorizedException();
    return true;
  }
}
