import { Injectable } from '@nestjs/common';
import { subHours } from 'date-fns';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import {
  DIALOG_HOURS,
  TALK_MESSAGES,
} from '../constants/dialog-limits.constants.js';
import { Talk } from '../interfaces/talk.interface.js';
import { talkOf } from '../rules/talk-of.js';

@Injectable()
export class DialogTalk {
  constructor(private readonly messages: ClientBotMessages) {}

  /** What the model remembers: the last day of the chat. Null: nothing waits for an answer. */
  async read(chatId: string, now: Date): Promise<Talk | null> {
    const rows = await this.messages.lastOf(
      chatId,
      subHours(now, DIALOG_HOURS),
      TALK_MESSAGES,
    );
    return talkOf(rows);
  }
}
