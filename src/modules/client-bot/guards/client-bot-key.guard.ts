import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import { sameSecret } from '../../../shared/http/same-secret.js';
import { ClientBotConfig } from '../services/client-bot-config.service.js';

/** Only the process of client bots, by its key. nginx closes these addresses from outside, the key is checked anyway. */
@Injectable()
export class ClientBotKeyGuard implements CanActivate {
  constructor(private readonly config: ClientBotConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const { values } = this.config;
    if (!values) throw new NotFoundException();
    const request = context.switchToHttp().getRequest<Request>();
    if (!sameSecret(request.headers['x-bot-key'], values.key))
      throw new UnauthorizedException();
    return true;
  }
}
