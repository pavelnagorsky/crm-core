import { ClientBotEventType } from '../enums/client-bot-event-type.enum.js';
import { ClientBotPressOrigin } from '../enums/client-bot-press-origin.enum.js';
import { ClientPress } from './client-press.type.js';

/** What a person did in a bot. */
export interface ClientBotUpdate {
  botId: string;
  person: { telegramUserId: bigint; name: string };
  event: ClientBotEvent;
}

export type ClientBotEvent =
  | { type: ClientBotEventType.START; code: string | null; messageId: number }
  | { type: ClientBotEventType.TEXT; text: string; messageId: number }
  | {
      type: ClientBotEventType.CONTACT;
      phone: string;
      userId: bigint | null;
      messageId: number;
    }
  | {
      type: ClientBotEventType.PHOTO;
      photoId: string;
      caption: string | null;
      messageId: number;
    }
  | { type: ClientBotEventType.OTHER; messageId: number }
  | {
      type: ClientBotEventType.PRESS;
      press: ClientPress;
      from: ClientBotPressOrigin;
      messageId: number;
    }
  | { type: ClientBotEventType.BLOCKED }
  | { type: ClientBotEventType.UNBLOCKED };
