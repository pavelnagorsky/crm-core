import { Injectable } from '@nestjs/common';
import regularExpressions from '../../../shared/regular-expressions.js';
import { PROCESS_TIMEOUT_MS } from '../constants/client-bot-queue.constants.js';
import { ManagedTokenStatus } from '../enums/managed-token-status.enum.js';
import { ManagedTokenAnswer } from '../interfaces/managed-token-answer.type.js';
import { ClientBotConfig } from './client-bot-config.service.js';

/** The team bot manages the bots of salons, so only it can ask Telegram for their tokens. */
@Injectable()
export class ManagedTokensClient {
  constructor(private readonly config: ClientBotConfig) {}

  current(telegramBotId: bigint): Promise<ManagedTokenAnswer> {
    return this.ask('token', telegramBotId);
  }

  /** The old token stops working at once. */
  replace(telegramBotId: bigint): Promise<ManagedTokenAnswer> {
    return this.ask('replace-token', telegramBotId);
  }

  private async ask(
    path: 'token' | 'replace-token',
    telegramBotId: bigint,
  ): Promise<ManagedTokenAnswer> {
    const { managedUrl, managedKey } = this.config.required;
    const base = managedUrl.replace(regularExpressions.trailingSlashes, '');
    try {
      const response = await fetch(`${base}/managed/${path}`, {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'Content-Type': 'application/json',
          'X-Bot-Key': managedKey,
        },
        body: JSON.stringify({ telegramBotId: Number(telegramBotId) }),
        signal: AbortSignal.timeout(PROCESS_TIMEOUT_MS),
      });
      if (response.status !== 200) {
        await response.body?.cancel();
        return { status: ManagedTokenStatus.RETRY };
      }
      const { status, token } = (await response.json()) as Record<
        string,
        unknown
      >;
      if (status === ManagedTokenStatus.OK && typeof token === 'string')
        return { status, token };
      return {
        status:
          status === ManagedTokenStatus.GONE
            ? ManagedTokenStatus.GONE
            : ManagedTokenStatus.RETRY,
      };
    } catch {
      // The team bot restarts or Telegram is slow: says nothing about the bot of the salon.
      return { status: ManagedTokenStatus.RETRY };
    }
  }
}
