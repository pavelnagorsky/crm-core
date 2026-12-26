import { ClientButton } from './client-button.type.js';
import { TextSpan } from './text-span.interface.js';

/** One look for every message of a bot of a salon: the words are ours, the process draws them. */
export interface ClientScreen {
  /** The dot before the title. */
  tone: 'good' | 'wait' | 'bad' | 'check' | null;
  title: string | null;
  /** Bold: when the visit is. */
  when: string | null;
  lines: (string | TextSpan[])[];
  /** Telegram takes it by the address itself. */
  photoUrl: string | null;
  /** Small lines under them: the address, the phone. */
  notes: string[];
  /** Above an answer of a person. */
  author: string | null;
  buttons: ClientButton[][];
  /** Under the input field; only without `buttons`. */
  keyboard: 'menu' | 'phone' | null;
}
