/** What goes with the text of an answer of the AI: buttons the server puts together itself. */
export interface TelegramAnswerExtras {
  /** The text without the message for a client, which is in `copy`. */
  markdown: string;
  /** The business of the records: an administrator of Klendo may have another one chosen by now. */
  brand: string;
  records: { kind: 'booking' | 'client'; id: string; label: string }[];
  copy: { label: string; text: string } | null;
  link: { label: string; url: string } | null;
}
