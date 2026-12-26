export interface ClientDialogJob {
  chatId: string;
  /** ISO, `ClientBotChat.answerAt`: a job of another moment does nothing. */
  answerAt: string;
}
