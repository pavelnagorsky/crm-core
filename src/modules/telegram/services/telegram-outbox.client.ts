import { Injectable } from '@nestjs/common';
import regularExpressions from '../../../shared/regular-expressions.js';
import { OUTBOX_TIMEOUT_MS } from '../constants/telegram-card-queue.constants.js';
import { TelegramOutboxStatus } from '../enums/telegram-outbox-status.enum.js';
import { TelegramDraft } from '../interfaces/telegram-draft.interface.js';
import { TelegramOutboxAnswer } from '../interfaces/telegram-outbox-answer.type.js';
import { TelegramOutboxMessage } from '../interfaces/telegram-outbox-message.interface.js';
import { readSendAnswer } from '../utils/read-send-answer.js';
import { TelegramSettings } from './telegram-settings.service.js';

/** Hands a message to the bot. Anything but a known answer throws, and the queue repeats the job. */
@Injectable()
export class TelegramOutboxClient {
  constructor(private readonly settings: TelegramSettings) {}

  async send(message: TelegramOutboxMessage): Promise<TelegramOutboxAnswer> {
    const response = await this.post('outbox', message);
    if (response.status !== 200) {
      await response.body?.cancel();
      throw new Error(`telegram outbox answered ${response.status}`);
    }
    const answer = readSendAnswer(await response.json(), TelegramOutboxStatus);
    if (!answer) throw new Error('telegram outbox answered something unknown');
    return answer;
  }

  /** A growing message that Telegram hides by itself: nobody repeats a lost one. */
  async sendDraft(draft: TelegramDraft): Promise<void> {
    const response = await this.post('draft', draft);
    await response.body?.cancel();
    if (!response.ok)
      throw new Error(`telegram draft answered ${response.status}`);
  }

  private post(path: 'outbox' | 'draft', body: object): Promise<Response> {
    const { config } = this.settings;
    if (!config) throw new Error('telegram bot is not configured');
    const base = config.outboxUrl.replace(
      regularExpressions.trailingSlashes,
      '',
    );
    return fetch(`${base}/${path}`, {
      method: 'POST',
      // The key never follows a redirect.
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        'X-Bot-Key': config.outboxKey,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(OUTBOX_TIMEOUT_MS),
    });
  }
}
