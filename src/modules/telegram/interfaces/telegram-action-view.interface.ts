import { TelegramCardText } from './telegram-card-text.interface.js';

/** An action the AI offers: a message with buttons, and the same message after a press. */
export interface TelegramActionView {
  id: string;
  /**
   * `waiting` - for the press; `expired` - too old, asks to check; `unclear` - still running, asks to
   * check in a few seconds.
   */
  state: 'waiting' | 'expired' | 'unclear' | 'final';
  text: TelegramCardText;
  notice: string | null;
  /** The press sends the place of the button. */
  confirm: { label: string; danger: boolean }[];
  /** `choice` 0 of the request that offered the action. */
  other: { label: string; request: string } | null;
  drop: string;
  /** Once it has ended: what else the person asked for, as `choice` `index` of the request. */
  next: { label: string; request: string; index: number } | null;
}
