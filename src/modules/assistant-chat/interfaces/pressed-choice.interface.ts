import { AssistantAction } from '@prisma/client';

/** The message a choice was pressed under, to show in it what was chosen. */
export interface PressedChoice {
  chosen: string;
  /** Null: the message offers an action. */
  answer: string | null;
  action: AssistantAction | null;
}
