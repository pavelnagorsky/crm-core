import { BeforeApplicationShutdown, Injectable, Logger } from '@nestjs/common';
import { ClientBotChatWithBot } from '../../client-bot/interfaces/client-bot-chat-with-bot.type.js';
import { ClientBotAccesses } from '../../client-bot/services/client-bot-accesses.service.js';
import { ClientBotProcessClient } from '../../client-bot/services/client-bot-process.client.js';
import {
  DIALOG_ANSWER_TIMEOUT_MS,
  DIALOG_STOP_CHECK_MS,
  TYPING_REPEAT_MS,
} from '../constants/dialog-queue.constants.js';
import { DialogRequests } from './dialog-requests.service.js';

/** While the model thinks: «печатает…» for the person, and what breaks the answer off. */
@Injectable()
export class DialogSignals implements BeforeApplicationShutdown {
  private readonly logger = new Logger(DialogSignals.name);
  private readonly shutdown = new AbortController();

  constructor(
    private readonly requests: DialogRequests,
    private readonly accesses: ClientBotAccesses,
    private readonly telegram: ClientBotProcessClient,
  ) {}

  /** A deploy: people get «try again» at once, not a silence until the cron. */
  beforeApplicationShutdown(): void {
    this.shutdown.abort();
  }

  /** Nobody waits for it and nobody repeats a lost one. */
  type({ bot, telegramUserId }: ClientBotChatWithBot): void {
    void this.telegram
      .typing(this.accesses.of(bot), Number(telegramUserId))
      .catch(() => undefined);
  }

  start(chat: ClientBotChatWithBot, requestId: string) {
    const stop = new AbortController();
    const timeout = AbortSignal.timeout(DIALOG_ANSWER_TIMEOUT_MS);
    const type = () => this.type(chat);
    const watch = () =>
      void this.requests
        .shouldStop(requestId)
        .then((should) => should && stop.abort())
        .catch((error: unknown) =>
          this.logger.warn(`stop check of a dialogue failed: ${String(error)}`),
        );
    type();
    const timers = [
      setInterval(type, TYPING_REPEAT_MS),
      setInterval(watch, DIALOG_STOP_CHECK_MS),
    ];
    return {
      signal: AbortSignal.any([stop.signal, timeout, this.shutdown.signal]),
      /** Null: the person has written more. */
      errorCode: () => {
        if (stop.signal.aborted) return null;
        if (timeout.aborted) return 'TIMEOUT';
        return this.shutdown.signal.aborted ? 'RESTART' : 'FAILED';
      },
      end: () => timers.forEach(clearInterval),
    };
  }
}
