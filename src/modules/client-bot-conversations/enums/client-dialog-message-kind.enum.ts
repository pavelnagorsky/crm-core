/** Of a client: values are `ClientBotMessage.kind`. Whatever the salon says is a TEXT. */
export enum ClientDialogMessageKind {
  TEXT = 'TEXT',
  PHOTO = 'PHOTO',
  /** A button of the menu; its words are the text. */
  PRESS = 'PRESS',
  START = 'START',
  /** Shared the phone. */
  CONTACT = 'CONTACT',
  /** A voice, a sticker, a file: the bot does not take them. */
  OTHER = 'OTHER',
}
