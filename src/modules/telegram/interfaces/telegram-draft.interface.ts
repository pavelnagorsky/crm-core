/** Body of POST /draft: what the AI is doing now. */
export interface TelegramDraft {
  chatId: number;
  draftId: number;
  text: string;
}
