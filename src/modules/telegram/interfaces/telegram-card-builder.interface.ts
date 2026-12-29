import { TelegramCard } from '@prisma/client';
import { TelegramScreen } from './telegram-screen.type.js';

/** The owner of a kind builds its view from the current state. */
export interface TelegramCardBuilder {
  /**
   * Checks the access of the person now and reads the current state. Null: nothing to show. A card not sent yet is
   * closed then, a sent one stays as it is.
   */
  build(
    card: TelegramCard,
    userId: string,
    now: Date,
  ): Promise<TelegramScreen | null>;

  /**
   * What stays in the chat of a person whose link does not work any more (a password reset): nothing of the client.
   * Absent: such a card is left as it is.
   */
  withdrawn?(card: TelegramCard): TelegramScreen;

  /**
   * The card is sent although its business is closed by billing: the notice about the subscription, a card the
   * person asked for, the end of a request to the AI. Absent or false: a closed business sends nothing.
   */
  sendsWhenClosed?(card: TelegramCard): boolean;
}
