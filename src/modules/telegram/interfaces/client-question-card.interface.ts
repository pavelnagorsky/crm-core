/** What a person of the salon may do with a question of a client now. */
export type ClientQuestionAction =
  'reply' | 'writeMore' | 'takeOver' | 'release' | 'close' | 'mute' | 'unmute';

/** A question of a client in the bot of the team, docs/client-bot-api.md «A client's question». */
export interface ClientQuestionCard {
  /** Of the conversation. */
  id: string;
  tone: 'good' | 'wait' | 'bad' | 'check';
  title: string;
  subject: string;
  /** What the client wrote, with «» already. */
  lines: string[];
  /** Small lines: the phone and the branch, the booking, what happens next. */
  notes: string[];
  /** A short-lived public address: Telegram downloads it by itself. */
  photoUrl: string | null;
  historyUrl: string | null;
  actions: ClientQuestionAction[];
}
