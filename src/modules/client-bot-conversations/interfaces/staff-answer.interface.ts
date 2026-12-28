import { TextSpan } from '../../client-bot/interfaces/text-span.interface.js';

export interface StaffAnswer {
  userId: string;
  /** Empty only with a photo. */
  lines: TextSpan[][];
  /** Saved by `ClientBotPhotos` for the bot of this chat. */
  photoKey?: string;
  /** Somebody else leads the talk, and the person answers anyway. */
  takeOver: boolean;
  /** Of a talk the answer starts. */
  locationId: string | null;
  /** Of the message in Telegram or of the request: a repeat is not sent again. */
  externalId: string;
}
