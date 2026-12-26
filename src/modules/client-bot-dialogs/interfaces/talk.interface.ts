import { TalkLine } from './talk-line.interface.js';

export interface Talk {
  before: TalkLine[];
  /** Texts of the client nobody has answered. */
  fresh: string[];
  /** When the last of them was received. */
  until: Date;
  /** Labels the server has written: facts, unlike the words of the bot. */
  serverButtons: string[];
}
