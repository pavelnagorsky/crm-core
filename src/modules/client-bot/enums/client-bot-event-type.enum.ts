export enum ClientBotEventType {
  START = 'start',
  TEXT = 'text',
  CONTACT = 'contact',
  PHOTO = 'photo',
  /** Voice, sticker, file. */
  OTHER = 'other',
  PRESS = 'press',
  BLOCKED = 'blocked',
  UNBLOCKED = 'unblocked',
}
