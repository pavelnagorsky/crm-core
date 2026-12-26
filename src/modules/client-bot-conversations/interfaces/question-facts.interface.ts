import { ClientBotConversationStatus } from '@prisma/client';
import { DialogUnreachable } from '../enums/dialog-unreachable.enum.js';

/** What the card of a question is made of, for one person of the salon. */
export interface QuestionFacts {
  id: string;
  status: ClientBotConversationStatus;
  /** As in Telegram. */
  name: string;
  phone: string | null;
  placeName: string;
  isMuted: boolean;
  /** Why the client gets no messages; null: they do. */
  unreachable: DialogUnreachable | null;
  /** Leads the talk now; null: nobody. */
  leader: { name: string; isViewer: boolean } | null;
  isWaiting: boolean;
  isReminded: boolean;
  /** The hour is over, the client has the phone of the salon. */
  isReleased: boolean;
  /** Unanswered words, the oldest first; null: a photo without words. */
  texts: (string | null)[];
  /** «суббота, 2 января, 18:30». */
  booking: string | null;
  photoUrl: string | null;
  historyUrl: string;
}
