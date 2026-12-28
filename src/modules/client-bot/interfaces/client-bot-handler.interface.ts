import { ClientBotEventType } from '../enums/client-bot-event-type.enum.js';
import { ClientPress } from './client-press.type.js';
import { ClientBotTurn } from './client-bot-turn.interface.js';

export type ClientBotHandlerKey =
  | Exclude<`${ClientBotEventType}`, 'press' | 'blocked' | 'unblocked'>
  | `press:${Exclude<ClientPress['do'], 'choice'>}`
  /** `do` of the value a choice was given by its owner. */
  | `choice:${string}`;

/** An answer to a step of a person. A note for the button, or null; screens go as messages. */
export interface ClientBotHandler {
  readonly keys: readonly ClientBotHandlerKey[];
  /** Also answers in a bot the salon or Klendo has switched off: what a person already has stays theirs. */
  readonly worksWhenClosed?: boolean;
  handle(turn: ClientBotTurn): Promise<string | null>;
}
