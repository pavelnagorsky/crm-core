export enum ClientBotPressOrigin {
  /** Under a message: `messageId` is that message. */
  BUTTON = 'button',
  /** Under the input field: `messageId` is the message of the person with the words of the menu. */
  MENU = 'menu',
}
