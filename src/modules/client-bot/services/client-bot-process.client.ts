import { Injectable } from '@nestjs/common';
import regularExpressions from '../../../shared/regular-expressions.js';
import { readSendAnswer } from '../../telegram/utils/read-send-answer.js';
import {
  PROCESS_TIMEOUT_MS,
  SETUP_TIMEOUT_MS,
  TYPING_TIMEOUT_MS,
} from '../constants/client-bot-queue.constants.js';
import { ClientBotCheckStatus } from '../enums/client-bot-check-status.enum.js';
import { ClientBotSendStatus } from '../enums/client-bot-send-status.enum.js';
import { ClientBotWorkStatus } from '../enums/client-bot-work-status.enum.js';
import { ClientBotAccess } from '../interfaces/client-bot-access.interface.js';
import { ClientBotLook } from '../interfaces/client-bot-look.interface.js';
import { ClientBotSendAnswer } from '../interfaces/client-bot-send-answer.type.js';
import { ClientScreen } from '../interfaces/client-screen.interface.js';
import { ClientBotConfig } from './client-bot-config.service.js';

/** The process client-bot of klendo-bots: draws messages and talks to Telegram. An unknown answer throws. */
@Injectable()
export class ClientBotProcessClient {
  constructor(private readonly config: ClientBotConfig) {}

  async send(
    bot: ClientBotAccess,
    message: {
      chatId: number;
      messageId: number | null;
      silent: boolean;
      screen: ClientScreen;
    },
  ): Promise<ClientBotSendAnswer> {
    const answer = readSendAnswer(
      await this.ask('outbox', { bot, ...message }, PROCESS_TIMEOUT_MS),
      ClientBotSendStatus,
    );
    if (!answer) throw new Error('client bot answered something unknown');
    return answer;
  }

  /** «печатает…»: nobody repeats a lost one. */
  async typing(bot: ClientBotAccess, chatId: number): Promise<void> {
    const response = await this.post(
      'typing',
      { bot, chatId },
      TYPING_TIMEOUT_MS,
    );
    await response.body?.cancel();
  }

  setup(
    bot: ClientBotAccess,
    look: ClientBotLook,
  ): Promise<ClientBotWorkStatus> {
    return this.work('setup', { bot, ...look });
  }

  /** Takes the webhook away. */
  teardown(bot: ClientBotAccess): Promise<ClientBotWorkStatus> {
    return this.work('teardown', { bot });
  }

  /** Up to CHECK_BATCH bots. */
  async check(
    bots: ClientBotAccess[],
  ): Promise<Map<string, ClientBotCheckStatus>> {
    const body = await this.ask('check', { bots }, SETUP_TIMEOUT_MS);
    const checked = (body as { bots?: { id: string; status: string }[] }).bots;
    if (!Array.isArray(checked))
      throw new Error('client bot answered something unknown');
    return new Map(
      checked.map(({ id, status }) => [
        id,
        oneOf(ClientBotCheckStatus, status) ?? ClientBotCheckStatus.UNKNOWN,
      ]),
    );
  }

  private async work(
    path: 'setup' | 'teardown',
    body: object,
  ): Promise<ClientBotWorkStatus> {
    const { status } = (await this.ask(path, body, SETUP_TIMEOUT_MS)) as {
      status?: unknown;
    };
    const known = oneOf(ClientBotWorkStatus, status);
    if (!known) throw new Error('client bot answered something unknown');
    return known;
  }

  private async ask(
    path: string,
    body: object,
    timeout: number,
  ): Promise<object> {
    const response = await this.post(path, body, timeout);
    if (response.status !== 200) {
      await response.body?.cancel();
      throw new Error(`client bot answered ${response.status}`);
    }
    const answer: unknown = await response.json();
    return typeof answer === 'object' && answer ? answer : {};
  }

  private post(path: string, body: object, timeout: number): Promise<Response> {
    const { outboxUrl, outboxKey } = this.config.required;
    const base = outboxUrl.replace(regularExpressions.trailingSlashes, '');
    return fetch(`${base}/${path}`, {
      method: 'POST',
      // The key never follows a redirect.
      redirect: 'manual',
      headers: { 'Content-Type': 'application/json', 'X-Bot-Key': outboxKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
  }
}

function oneOf<T extends string>(
  values: Record<string, T>,
  value: unknown,
): T | null {
  return Object.values(values).find((known) => known === value) ?? null;
}
