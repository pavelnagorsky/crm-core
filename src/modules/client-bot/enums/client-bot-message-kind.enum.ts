/** Kinds of messages this module builds itself; other modules name theirs in their own enums. */
export enum ClientBotMessageKind {
  /** The bot is not opened to clients yet, or the salon has stopped it. */
  NOT_WORKING = 'NOT_WORKING',
  /** The salon has another bot now. */
  MOVED = 'MOVED',
  /** The bot of the previous owner is switched off. */
  FAREWELL = 'FAREWELL',
  /** A ready screen, `ClientBotAnswer`. */
  ANSWER = 'ANSWER',
  /** The same, but it says that the question is passed on to a person of the salon: nobody has answered yet. */
  PASSED_ON = 'PASSED_ON',
}
