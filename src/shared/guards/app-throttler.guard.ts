import { ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
} from '@nestjs/throttler';
import type {
  ThrottlerModuleOptions,
  ThrottlerStorage,
} from '@nestjs/throttler';
import { Request } from 'express';
import { ITelegramConfig } from '../../config/interfaces/telegram-config.interface.js';
import { AppException } from '../exceptions/app.exception.js';
import { sameSecret } from '../http/same-secret.js';
import regularExpressions from '../regular-expressions.js';
import { ErrorCode } from '../validation/error-codes.enum.js';

@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  private readonly botKey: string | undefined;

  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storage: ThrottlerStorage,
    reflector: Reflector,
    config: ConfigService,
  ) {
    super(options, storage, reflector);
    this.botKey = config.get<ITelegramConfig>('telegram')?.botKey;
  }

  /**
   * By IP. All people of the Telegram bot share its IP, so a request with the right bot key counts by the person it
   * names; without the key nobody chooses what they are counted by.
   */
  protected override async getTracker(req: Request): Promise<string> {
    const person = req.headers['x-bot-user'];
    if (
      this.botKey &&
      typeof person === 'string' &&
      regularExpressions.telegramUserId.test(person) &&
      sameSecret(req.headers['x-bot-key'], this.botKey)
    )
      return `telegram:${person}`;
    return super.getTracker(req);
  }

  protected override async throwThrottlingException(
    _context: ExecutionContext,
  ): Promise<void> {
    throw new AppException(
      ErrorCode.TOO_MANY_REQUESTS,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
